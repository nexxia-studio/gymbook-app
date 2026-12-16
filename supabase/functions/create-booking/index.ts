import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
// GYM-238 — chrome des emails composée depuis nexxia_gyms.
import { loadGymBranding, emailSender, emailShell } from '../_shared/gym-branding.ts'
// GYM-391 — la ligne de la boîte de réception et le push, en un seul geste.
import { notifier, textes } from '../_shared/notify.ts'

// L'embed to-one (activities, coaches) est typé en TABLEAU par le client généré ; à
// l'exécution PostgREST renvoie un objet unique. Même contournement qu'admin-book-member.
function embeddedName(rel: unknown, fallback: string): string {
  const value = rel as { name?: string } | { name?: string }[] | null
  const one = Array.isArray(value) ? value[0] ?? null : value
  return one?.name ?? fallback
}
// GYM-226 — les lectures de garde (abonnement ouvrant, crédit disponible, plafond de
// réservations à venir) vivent dans _shared, partagées avec admin-book-member.
//
// 🔴 `checkMemberQuota` A DISPARU DE CETTE LISTE le 21/09 : le quota de MEMBRES du plan
// Viniz ne borne plus la réservation (décision produit — la limite borne l'ARRIVÉE d'un
// membre, jamais la réservation d'un membre existant). Seul `max_active_bookings` en est
// conservé, désormais lu pour lui-même par `getMaxActiveBookings`.
import {
  buildCreateBookingRpcParams,
  countFutureConfirmedBookings,
  getMaxActiveBookings,
  hasAccessRights,
  hasAvailableCredits,
  readSlotForBooking,
} from '../_shared/booking-guards.ts'
import { classifyRpcOutcome, evaluateBookingGuards } from './logic.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface BookingRequest {
  slot_id: string
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function errorResponse(status: number, message: string, code?: string) {
  return jsonResponse({ error: true, code: code ?? 'ERROR', message }, status)
}

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    // Auth client using the user's JWT
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return errorResponse(401, 'Non authentifié', 'UNAUTHORIZED')

    const supabaseUser = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    })

    // Admin client for writes
    const supabaseAdmin = createClient(supabaseUrl, serviceKey)

    // 1. Verify authentication
    const { data: { user }, error: authError } = await supabaseUser.auth.getUser()
    if (authError || !user) return errorResponse(401, 'Non authentifié', 'UNAUTHORIZED')

    // Parse body
    const { slot_id: slotId } = await req.json() as BookingRequest
    if (!slotId) return errorResponse(400, 'slot_id requis', 'MISSING_SLOT_ID')

    // 2. Get member profile
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('id, gym_id, noshow_count, suspended_until, push_token, first_name, email, phone')
      .eq('id', user.id)
      .single()

    if (!profile) return errorResponse(404, 'Profil introuvable', 'PROFILE_NOT_FOUND')

    // 3. GYM-428 — lecture du créneau (et de sa gratuité), puis toutes les gardes, dans
    //    `logic.ts`. `isFree` vient UNIQUEMENT de `readSlotForBooking` (service_role) : jamais
    //    du body. Ordre : créneau, salle, SUSPENDED (cours payant seulement), téléphone,
    //    doublon, plafond, droits ou crédits, PAYMENT_REQUIRED. Aucune écriture avant la RPC.
    const decision = await evaluateBookingGuards({ profile }, {
      readSlot: () => readSlotForBooking(
        supabaseAdmin,
        slotId,
        'coach_id, starts_at, ends_at, capacity, status, activities(name, requires_coach), coaches(name)',
      ),
      findExisting: async () => {
        const { data: existingRows } = await supabaseAdmin
          .from('bookings')
          .select('id, status')
          .eq('member_id', user.id)
          .eq('slot_id', slotId)
          .limit(1)
        return existingRows?.[0] ?? null
      },
      getMaxActiveBookings: (gymId) => getMaxActiveBookings(supabaseAdmin, gymId),
      countFutureConfirmed: () => countFutureConfirmedBookings(supabaseAdmin, user.id),
      hasAccessRights: (gymId) => hasAccessRights(supabaseAdmin, user.id, gymId),
      hasAvailableCredits: (gymId) => hasAvailableCredits(supabaseAdmin, user.id, gymId),
    })
    if (decision.kind === 'refuse') return jsonResponse(decision.body, decision.status)

    const { slot, existingBooking, guards, hasSubscription } = decision
    // If existing booking is cancelled → its row is reused by the RPC below.

    // 🔴 LE QUOTA DE MEMBRES A ÉTÉ RETIRÉ (21/09) : il refusait la réservation de TOUS les
    //    membres d'une salle au-delà de sa limite. Il garde l'ARRIVÉE, pas la RÉSERVATION.
    //    Détail : _shared/booking-guards.ts.

    // GYM-69 — le débit du crédit est déplacé APRÈS la confirmation du siège
    // (chemin 'confirmed' plus bas). Aucun débit ici, ni sur le chemin waitlist.
    // ============================================================

    // ============================================================
    // GYM-70 — capacité + insertion/réactivation + débit crédit dans UNE transaction.
    // Le verrou FOR UPDATE sur la ligne du créneau (dans la RPC) sérialise la dernière
    // place : 2 requêtes simultanées → 1 seule 'confirmed', l'autre repart 'full' → waitlist.
    // Le débit FIFO est atomique avec l'insert (NO_CREDIT annule tout).
    // ============================================================
    const idempotencyKey = `${user.id}-${slotId}`

    // Les paramètres passent TOUJOURS par le constructeur : garde sautée ⇒ p_expect_free.
    const { data: rpcResult, error: rpcError } = await supabaseAdmin.rpc(
      'create_booking_atomic',
      buildCreateBookingRpcParams({
        memberId: user.id,
        slotId,
        gymId: slot.gym_id,
        hasSubscription,
        existingBookingId: existingBooking?.status === 'cancelled' ? existingBooking.id : null,
        guards,
      }),
    )

    // `not_free` d'abord (la RPC n'a rien écrit), puis NO_CREDIT / erreur. Jamais de nouvelle
    // tentative avec p_expect_free = false.
    const outcome = classifyRpcOutcome(rpcResult, rpcError)
    if (outcome.kind === 'refuse') return jsonResponse(outcome.body, outcome.status)

    // Plein → chemin waitlist ACTUEL inchangé (hors verrou, aucun débit).
    if (outcome.kind === 'full') {
      // ═══ GYM-280 — LA POSITION EST ATTRIBUÉE SOUS LE VERROU ══════════════════════
      //
      // 🔴 CE QUI ÉTAIT ÉCRIT ICI : `(count of waitlisted) + 1`, calculé HORS de tout
      // verrou — le commentaire d'origine l'annonçait lui-même. Sous charge, huit
      // requêtes lisent le compteur avant qu'aucune n'ait inséré. Mesuré au test
      // GYM-217 : 8 membres en attente, 4 positions distinctes, 5 d'entre eux en
      // position 2, et les positions 3 à 6 jamais attribuées.
      //
      // `waitlist_join_atomic` prend LE MÊME verrou sur la ligne du créneau que
      // `create_booking_atomic` et calcule la position dessous. Elle gère aussi la
      // réactivation d'une réservation annulée, et remet à NULL les colonnes de
      // notification — ce que le code d'ici ne faisait pas, laissant un ancien
      // `waitlist_notified_at` rendre le membre invisible pour toujours.
      const { data: wlResult, error: wlError } = await supabaseAdmin.rpc('waitlist_join_atomic', {
        p_member_id: user.id,
        p_slot_id: slotId,
        p_gym_id: slot.gym_id,
        p_existing_booking_id: existingBooking?.status === 'cancelled' ? existingBooking.id : null,
      })

      if (wlError || !wlResult?.booking_id) {
        return errorResponse(500, wlError?.message ?? 'waitlist join failed', 'INSERT_FAILED')
      }

      // Relecture pour conserver la forme de réponse (booking complet), comme le fait
      // déjà le chemin 'confirmed' juste en dessous.
      const { data: booking } = await supabaseAdmin
        .from('bookings')
        .select()
        .eq('id', wlResult.booking_id as string)
        .single()

      return jsonResponse({ booking, status: 'waitlisted', position: wlResult.position })
    }

    // Confirmé — la RPC a inséré/réactivé le siège ET débité le crédit atomiquement.
    // On relit la ligne pour conserver la forme de réponse (booking complet) + email.
    const { data: booking } = await supabaseAdmin
      .from('bookings')
      .select()
      .eq('id', rpcResult.booking_id)
      .single()

    // 9. Send confirmation email (non-blocking)
    // (trigger trg_update_bookings_count maintains time_slots.bookings_count)
    // ⚠️ CORRECTIF PRÉALABLE (GYM-238) : ces deux casts faisaient ÉCHOUER `deno check` sur
    // cette fonction, AVANT ce lot — l'embed to-one est typé en TABLEAU par le client
    // généré alors que PostgREST renvoie un objet unique. Le dépôt a déjà la parade, dans
    // admin-book-member et mark-attendance : passer par `unknown`, puis tolérer les deux
    // formes. Sans ça, le gate « deno check → exit 0 » de ce lot était inatteignable ici.
    const activityName = embeddedName(slot.activities, 'Cours')
    const coachName = embeddedName(slot.coaches, '')
    // GYM-229 — pas de coach, pas de ligne. Une activité en accès libre (Open Gym) n'en a
    // aucun : un libellé « Coach » suivi d'un blanc n'informe de rien et se lit comme une
    // donnée manquante. Le bloc entier disparaît, libellé compris.
    // (Ces emails n'ont pas de version texte — Resend ne reçoit qu'un champ `html`.)
    const coachLine = coachName
      ? `<p style="color:#9A9890;margin:0 0 4px;">Coach: ${coachName}</p>`
      : ''

    const startDate = new Date(slot.starts_at)
    const dateStr = startDate.toLocaleDateString('fr-BE', {
      timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long',
    })
    const timeStr = startDate.toLocaleTimeString('fr-BE', {
      timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit',
    })

    // GYM-391 — la réservation confirmée laisse une ligne dans la boîte de réception.
    // ⚠️ SANS PUSH (`push: false`) : le membre vient de réserver lui-même, l'app le lui a
    // déjà dit. Un push serait du bruit, et l'attendre allongerait cette réponse.
    // admin-book-member, lui, garde le push : là le membre n'est pas devant son écran.
    // Chemin 'confirmed' uniquement : une entrée en liste d'attente n'est pas une
    // réservation confirmée. `notifier` ne lève jamais : la réservation est faite.
    await notifier(supabaseAdmin, {
      gymId: slot.gym_id as string,
      memberId: user.id,
      type: 'booking_confirmed',
      ...textes.reservationConfirmee({ activite: activityName, jour: dateStr, heure: timeStr }),
      data: { booking_id: rpcResult.booking_id, slot_id: slotId },
      push: false,
    })

    try {
      const resendKey = Deno.env.get('RESEND_API_KEY')
      if (resendKey && profile.email) {

        // GYM-238 — 🔴 C'EST CET EMAIL QU'ANTOINE A REÇU EN QA LE 18/08 : le bouton
        // « Voir ma réservation » pointait `dopamine://bookings`, inerte dans Gmail comme
        // dans Apple Mail. Il devient un Universal Link, et toute la chrome est lue en base.
        const gym = await loadGymBranding(supabaseAdmin, slot.gym_id as string)

        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${resendKey}`,
          },
          body: JSON.stringify({
            from: emailSender(gym),
            to: profile.email,
            subject: `Réservation confirmée — ${activityName}`,
            html: emailShell(gym, {
              title: 'Réservation confirmée',
              width: 480,
              bodyHtml:
                `<p style="color:#6B6861;margin:0 0 8px;"><strong>${activityName}</strong></p>` +
                `<p style="color:#6B6861;margin:0 0 4px;">${dateStr} à ${timeStr}</p>` +
                coachLine,
              ctaLabel: 'Voir ma réservation',
              ctaPath: 'bookings',
            }),
          }),
        })
      }
    } catch {
      // Email send failure is non-blocking
    }

    return jsonResponse({
      booking,
      status: 'confirmed',
      activity: activityName,
      coach: coachName,
      starts_at: slot.starts_at,
    })
  } catch (err) {
    return errorResponse(500, (err as Error).message ?? 'Erreur interne', 'INTERNAL_ERROR')
  }
})
