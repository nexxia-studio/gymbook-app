// GYM-174 — Pointage des présences par le gérant (gym_admin / super_admin).
//
// INVERSION : non pointé = présent. Le gérant pointe depuis /planning. Deux actions :
//   - 'mark'   : change le statut d'UNE réservation ('attended' | 'no_show' | 'excused')
//                via mark_attendance_atomic (crédit + pénalités atomiques). Si la RPC
//                applique une SUSPENSION, on notifie le membre (push Expo + email Resend
//                brandé Dopamine), best-effort et jamais bloquant (pattern cancel-slot).
//   - 'walkin' : inscription à la volée d'un membre présent au comptoir → create_booking_atomic
//                (capacité/crédit/abonnement) puis mark_attendance_atomic(..,'attended').
//
// gym_id n'est JAMAIS pris du body : il vient du profil de l'appelant (isolation multi-tenant).
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2.110.7'
// GYM-238 — chrome des emails composée depuis nexxia_gyms.
import { loadGymBranding, emailSender, emailShell, type GymBranding } from '../_shared/gym-branding.ts'
// GYM-391 — la ligne de la boîte de réception et le push, en un seul geste.
import { notifier, textes } from '../_shared/notify.ts'
import { hasAccessRights, readSlotForBooking } from '../_shared/booking-guards.ts'
import { runWalkin } from './logic.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const RESEND_KEY = Deno.env.get('RESEND_API_KEY') ?? ''

type AttendanceStatus = 'attended' | 'no_show' | 'excused'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function errorResponse(status: number, code: string, message?: string) {
  return jsonResponse({ error: true, code, message: message ?? code }, status)
}

// GYM-175 — durée d'une suspension formulée à partir de sa DURÉE RÉELLE, jamais d'un
// libellé de type. La politique étant configurable par salle (noshow_rules), déduire
// « 2 semaines » de type === 'suspension_2w' ferait annoncer une durée fausse dès qu'un
// gérant saisit autre chose que 48 h / 336 h.
// SEUIL DE BASCULE À 72 h (exclu) : en dessous on garde les HEURES, qui disent mieux la
// sanction (« 48 h » plutôt que « 2 jours ») ; au-delà les jours redeviennent lisibles
// (336 h → « 14 jours »). Exemples : « 6 h », « 48 h », « 14 jours ».
//
// ⚠️ Même seuil que formatDuration() dans apps/mobile/constants/legal/params.ts : une
// suspension doit se lire de la même façon dans les CGU et dans la notification qui
// l'annonce. Toute modification ici doit y être reportée.
function formatSuspensionDuration(fromIso: string | null, toIso: string): string {
  const from = fromIso ? new Date(fromIso).getTime() : Date.now()
  const ms = new Date(toIso).getTime() - from
  const hours = Math.max(1, Math.round(ms / 3_600_000))
  if (hours < 72) return `${hours} h`
  const days = Math.max(1, Math.round(hours / 24))
  return days === 1 ? '1 jour' : `${days} jours`
}

function suspensionEmailHtml(
  gym: GymBranding,
  firstName: string | null,
  activityName: string,
  dateStr: string,
  untilStr: string,
  durationLabel: string,
): string {
  const greeting = firstName ? `Bonjour ${firstName},` : 'Bonjour,'
  return emailShell(gym, {
    emoji: '⚠️',
    title: `Compte suspendu ${durationLabel}`,
    bodyHtml:
      `<p style="color:#9A9890;font-size:13px;margin:0 0 20px;">${greeting}</p>` +
      `<p style="color:#3D3B36;font-size:14px;line-height:1.6;margin:0 0 12px;">Une absence a été enregistrée pour ton cours <strong>${activityName}</strong> du ${dateStr}. Suite à tes absences répétées, ton compte est suspendu jusqu'au <strong>${untilStr}</strong>.</p>` +
      `<p style="color:#3D3B36;font-size:14px;line-height:1.6;margin:0 0 12px;">Tu ne pourras pas réserver de cours pendant cette période. Pour toute question, contacte l'accueil de ta salle.</p>`,
  })
}

// Notifie best-effort le membre suspendu (push + email). Ne lève jamais.
async function notifySuspension(
  admin: SupabaseClient,
  // GYM-238 — la salle dont on emprunte l'identité. Passée plutôt que relue : l'appelant
  // l'a lue sur le PROFIL de l'appelant et validée contre le créneau.
  gymId: string,
  supabaseUrl: string,
  serviceKey: string,
  bookingId: string,
  // GYM-175 — plus de `penaltyType` : la durée annoncée se déduit de l'échéance, pas du
  // libellé. `appliedAt` peut être null (RPC antérieure au lot) → repli sur maintenant,
  // exact à quelques millisecondes puisque l'appel suit immédiatement la pénalité.
  appliedAt: string | null,
  expiresAt: string | null,
) {
  try {
    const { data: booking } = await admin
      .from('bookings')
      .select('member_id, time_slots(starts_at, activities(name))')
      .eq('id', bookingId)
      .single()
    if (!booking) return

    const { data: profile } = await admin
      .from('profiles')
      .select('email, first_name, push_token')
      .eq('id', booking.member_id)
      .single()
    if (!profile) return

    // L'embed to-one est typé en tableau par le client généré ; à l'exécution Supabase
    // renvoie un objet unique → passer par unknown puis tolérer les deux formes.
    const rawSlot = booking.time_slots as unknown as
      | { starts_at: string; activities: { name: string } | { name: string }[] | null }
      | { starts_at: string; activities: { name: string } | { name: string }[] | null }[]
      | null
    const slot = Array.isArray(rawSlot) ? rawSlot[0] ?? null : rawSlot
    const act = slot?.activities ?? null
    const activityName = (Array.isArray(act) ? act[0]?.name : act?.name) ?? 'Cours'
    const dateStr = slot?.starts_at
      ? new Date(slot.starts_at).toLocaleDateString('fr-BE', {
          timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long',
        })
      : '—'
    const untilStr = expiresAt
      ? new Date(expiresAt).toLocaleDateString('fr-BE', {
          timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
        })
      : '—'
    // Durée réelle, déduite de l'échéance (GYM-175).
    const durationLabel = expiresAt ? formatSuspensionDuration(appliedAt, expiresAt) : '—'

    // GYM-391 — le push qui partait d'ici passe par l'aide partagée : elle l'envoie ET écrit
    // la ligne 'no_show_suspension' de la boîte de réception, jeton ou pas.
    // ⚠️ `pushType` garde 'noshow_penalty', le `data.type` que ce push a toujours porté.
    // 🔴 GYM-317 — `gymId`, PAS `booking.gym_id` : le `select` de `booking` ne demande que
    // `member_id, time_slots(...)`, la colonne n'est jamais chargée. `gymId` vient du profil
    // de l'appelant (déjà validé) et sert aussi au branding juste en dessous.
    await notifier(admin, {
      gymId,
      memberId: booking.member_id as string,
      type: 'no_show_suspension',
      ...textes.suspensionNoShow({ activite: activityName, duree: durationLabel, jusquAu: untilStr }),
      data: { booking_id: bookingId, suspended_until: expiresAt },
      pushToken: (profile.push_token as string | null) ?? null,
      pushType: 'noshow_penalty',
    })

    const gym = await loadGymBranding(admin, gymId)

    if (RESEND_KEY && profile.email) {
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESEND_KEY}` },
        body: JSON.stringify({
          from: emailSender(gym),
          to: profile.email,
          // L'objet portait « Dopamine » en dur : il porte le nom de la salle.
          subject: `Compte suspendu ${durationLabel} — ${gym.name}`,
          html: suspensionEmailHtml(gym, profile.first_name, activityName, dateStr, untilStr, durationLabel),
        }),
      }).catch((e) => console.error('[mark-attendance] email error:', e))
    }
  } catch (e) {
    console.error('[mark-attendance] notifySuspension uncaught:', e)
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, serviceKey)

    // 1. Auth appelant + rôle gym_admin / super_admin.
    const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? ''
    if (!token) return errorResponse(401, 'UNAUTHORIZED', 'Non authentifié')

    const { data: { user }, error: authError } = await admin.auth.getUser(token)
    if (authError || !user) return errorResponse(401, 'UNAUTHORIZED', 'Non authentifié')

    const { data: adminProfile } = await admin
      .from('profiles')
      .select('role, gym_id')
      .eq('id', user.id)
      .single()

    if (!adminProfile || (adminProfile.role !== 'gym_admin' && adminProfile.role !== 'super_admin')) {
      return errorResponse(403, 'FORBIDDEN', 'Réservé au gérant de la salle')
    }
    if (!adminProfile.gym_id) return errorResponse(400, 'NO_GYM', 'Aucune salle associée à ce compte')
    const gymId = adminProfile.gym_id as string

    const body = await req.json().catch(() => null) as
      | { action?: string; booking_id?: string; status?: string; slot_id?: string; member_id?: string }
      | null
    if (!body?.action) return errorResponse(400, 'MISSING_ACTION', 'action requise (mark | walkin)')

    // ────────────────────────────────────────────────────────────────────────
    // ACTION 'mark' — changer le statut d'une réservation existante.
    // ────────────────────────────────────────────────────────────────────────
    if (body.action === 'mark') {
      const bookingId = body.booking_id
      const status = body.status as AttendanceStatus | undefined
      if (!bookingId) return errorResponse(400, 'MISSING_BOOKING_ID', 'booking_id requis')
      if (!status || !['attended', 'no_show', 'excused'].includes(status)) {
        return errorResponse(400, 'INVALID_STATUS', "status doit être 'attended', 'no_show' ou 'excused'")
      }

      // Appartenance : la réservation doit être dans la salle de l'appelant.
      const { data: booking } = await admin
        .from('bookings')
        .select('id, gym_id, status')
        .eq('id', bookingId)
        .single()
      if (!booking) return errorResponse(404, 'BOOKING_NOT_FOUND', 'Réservation introuvable')
      if (booking.gym_id !== gymId) return errorResponse(403, 'WRONG_GYM', 'Réservation hors de votre salle')

      const { data: result, error: rpcError } = await admin.rpc('mark_attendance_atomic', {
        p_booking_id: bookingId,
        p_new_status: status,
      })

      if (rpcError) {
        const msg = rpcError.message ?? ''
        if (msg.includes('INVALID_SOURCE_STATUS')) {
          return errorResponse(422, 'INVALID_SOURCE_STATUS', 'Cette réservation ne peut pas être pointée (annulée / liste d\'attente)')
        }
        if (msg.includes('INVALID_STATUS')) return errorResponse(400, 'INVALID_STATUS', msg)
        if (msg.includes('BOOKING_NOT_FOUND')) return errorResponse(404, 'BOOKING_NOT_FOUND', 'Réservation introuvable')
        console.error('[mark-attendance] mark_attendance_atomic failed:', rpcError)
        return errorResponse(500, 'MARK_FAILED', msg)
      }

      // Notification best-effort UNIQUEMENT si une suspension vient d'être appliquée.
      const penalty = (result?.penalty ?? null) as
        | { action?: string; type?: string; applied_at?: string | null; expires_at?: string | null }
        | null
      if (penalty?.action === 'applied' && penalty.expires_at) {
        await notifySuspension(admin, gymId, supabaseUrl, serviceKey, bookingId, penalty.applied_at ?? null, penalty.expires_at)
      }

      return jsonResponse({ ...result })
    }

    // ────────────────────────────────────────────────────────────────────────
    // ACTION 'walkin' — inscrire un membre présent au comptoir puis le pointer présent.
    // ────────────────────────────────────────────────────────────────────────
    if (body.action === 'walkin') {
      const slotId = body.slot_id
      const memberId = body.member_id
      if (!slotId || !memberId) return errorResponse(400, 'MISSING_PARAMS', 'slot_id et member_id requis')

      const { data: member } = await admin
        .from('profiles')
        .select('id, gym_id, role, deleted_at')
        .eq('id', memberId)
        .single()

      // GYM-428 — décision extraite dans logic.ts (salle du membre puis du créneau avant toute
      // décision de gratuité, `isFree` lu par le serveur, RPC via buildCreateBookingRpcParams).
      const result = await runWalkin(
        { gymId, memberId, slotId, member },
        {
          readSlot: () => readSlotForBooking(admin, slotId, 'status, starts_at, ends_at'),
          findExisting: async () => {
            const { data: existingRows } = await admin
              .from('bookings')
              .select('id, status')
              .eq('member_id', memberId)
              .eq('slot_id', slotId)
              .limit(1)
            return existingRows?.[0] ?? null
          },
          // GYM-443 : droit d'abonnement jugé sur le créneau ({ starts_at, ends_at }), 'canceling' et 'past_due' comptent.
          hasAccessRights: (slot) => hasAccessRights(admin, memberId, gymId, slot),
          createBooking: (params) => admin.rpc('create_booking_atomic', params),
          markAttended: (bookingId) => admin.rpc('mark_attendance_atomic', {
            p_booking_id: bookingId,
            p_new_status: 'attended',
          }),
        },
      )
      return jsonResponse(result.body, result.status)
    }

    return errorResponse(400, 'UNKNOWN_ACTION', `Action inconnue : ${body.action}`)
  } catch (err) {
    console.error('[mark-attendance] uncaught:', err)
    return errorResponse(500, 'SERVER_ERROR', (err as Error).message)
  }
})
