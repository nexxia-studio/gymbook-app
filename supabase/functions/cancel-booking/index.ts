// Redeploy 2026-07-09 — force la prise en compte de la rotation INTERNAL_FUNCTIONS_SECRET (train n°2
// prod) : le CLI saute un bundle identique ("No change found"), ce marqueur force un nouveau déploiement.
// Aucun changement de logique.
import { createClient } from 'npm:@supabase/supabase-js@2.110.7'
// GYM-238 — chrome des emails composée depuis nexxia_gyms.
import { loadGymBranding, emailSender, emailShell, type GymBranding } from '../_shared/gym-branding.ts'
// GYM-432 — lecture du créneau pour les LIBELLÉS seulement (activité, coach) ; la gratuité, le délai
// tardif et la salle viennent du retour de cancel_booking_atomic ; décisions dans logic.ts.
import { readSlotForBooking } from '../_shared/booking-guards.ts'
import {
  ALREADY_CANCELLED_BODY,
  buildCancelBookingRpcParams,
  callCancelWithDeadlockRetry,
  decideCancelRpcOutcome,
  decideServerReadStatus,
  missingContractFields,
  ownershipError,
  refundAnomaly,
  shouldApplyPenalty,
} from './logic.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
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

function emailHtml(gym: GymBranding, title: string, body: string, ctaText?: string, ctaHref?: string): string {
  const cta = ctaText
    ? `<a href="${ctaHref}" style="display:inline-block;background:#111111;color:#C8F000;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold;">${ctaText}</a>`
    : ''
  // GYM-238 — la chrome vient de la salle ; `cta` reste un bloc déjà composé par
  // l'appelant, donc il est passé dans le corps plutôt que via `ctaLabel`.
  return emailShell(gym, {
    title,
    width: 480,
    bodyHtml: body + (cta ? `<div style="margin-top:24px;">${cta}</div>` : ''),
  })
}

async function sendEmail(gym: GymBranding, resendKey: string, to: string, subject: string, html: string) {
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resendKey}` },
      // GYM-238 — nom d'expéditeur lu en base ; l'adresse reste le domaine vérifié Resend.
      body: JSON.stringify({ from: emailSender(gym), to, subject, html }),
    })
  } catch {
    // Non-blocking
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const resendKey = Deno.env.get('RESEND_API_KEY') ?? ''

    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return errorResponse(401, 'Non authentifié', 'UNAUTHORIZED')

    const supabaseUser = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    })
    const admin = createClient(supabaseUrl, serviceKey)

    // 1. Auth
    const { data: { user }, error: authError } = await supabaseUser.auth.getUser()
    if (authError || !user) return errorResponse(401, 'Non authentifié', 'UNAUTHORIZED')

    const { booking_id: bookingId } = await req.json() as { booking_id: string }
    if (!bookingId) return errorResponse(400, 'booking_id requis', 'MISSING_BOOKING_ID')

    console.log('[cancel-booking] Starting for booking:', bookingId, 'user:', user.id)

    // 2. Lecture serveur SANS verrou : propriétaire et statut. Le statut part en `p_expected_status`
    //    (jamais le corps de la requête) ; la fonction SQL le rejoue sous verrou.
    const { data: booking, error: bookingError } = await admin
      .from('bookings')
      .select('id, member_id, status')
      .eq('id', bookingId)
      .single()

    console.log('[cancel-booking] Booking found:', booking?.id, booking?.status, 'member_id:', booking?.member_id)
    if (bookingError) console.log('[cancel-booking] Booking query error:', bookingError)

    // GYM-428 — identité AVANT toute décision.
    const denied = ownershipError(booking, user.id)
    if (denied) {
      if (denied.status === 403) console.log('[cancel-booking] FORBIDDEN — booking.member_id', booking?.member_id, '!== user.id', user.id)
      return errorResponse(denied.status, denied.message, denied.code)
    }
    if (!booking) return errorResponse(404, 'Réservation introuvable', 'BOOKING_NOT_FOUND')
    // GYM-448 — déjà 'cancelled' (seconde requête de l'app) : 200 sans aucun effet. Autres statuts : 400.
    const read = decideServerReadStatus(booking.status)
    if (read.kind === 'already_cancelled') {
      console.log('[cancel-booking] already cancelled (lecture serveur), aucun effet:', JSON.stringify({ booking_id: bookingId }))
      return jsonResponse(ALREADY_CANCELLED_BODY)
    }
    if (read.kind === 'respond') return errorResponse(read.status, read.message, read.code)

    // 3. GYM-432 — UN appel : remboursement, passage en 'cancelled' et sortie de file dans la même
    //    transaction (créneau, réservation, lot). Délai tardif, créneau passé, gratuité et salle sont
    //    décidés en base. 40P01 (interblocage rare avec un pointage) : relance unique.
    const rpc = await callCancelWithDeadlockRetry(async () => {
      const { data, error } = await admin.rpc('cancel_booking_atomic', buildCancelBookingRpcParams({
        bookingId,
        memberId: user.id,
        expectedStatus: read.expectedStatus,
      }))
      return { data, error: error ? { code: error.code, message: error.message } : null }
    }, () => console.warn('[cancel-booking] 40P01 (interblocage), appel rejoué une fois:', JSON.stringify({ booking_id: bookingId })))
    if (rpc.error) console.error('[cancel-booking] cancel_booking_atomic failed:', JSON.stringify({ booking_id: bookingId, code: rpc.error.code, message: rpc.error.message }))

    const missing = missingContractFields(rpc.data)
    if (missing.length) console.error('[cancel-booking] retour cancelled incomplet:', JSON.stringify({ booking_id: bookingId, missing }))

    const outcome = decideCancelRpcOutcome(rpc.data, rpc.error)
    if (outcome.kind === 'respond') return errorResponse(outcome.status, outcome.message, outcome.code)
    // GYM-448 — annulée entre la lecture et le verrou : la fonction SQL n'a rien écrit ; 200 sans effet.
    if (outcome.kind === 'already_cancelled') {
      console.log('[cancel-booking] already cancelled (sous verrou), aucun effet:', JSON.stringify({ booking_id: bookingId }))
      return jsonResponse(ALREADY_CANCELLED_BODY)
    }

    const anomaly = refundAnomaly({ refundResult: outcome.refundResult, bookingId, gymId: outcome.gymId })
    if (anomaly) console.error(anomaly)

    // 5a. Sortie de file : annulée, file renumérotée par la fonction SQL ; ni pénalité, ni email.
    if (outcome.wasWaitlisted) {
      console.log('[cancel-booking] Waitlist cancelled + reordered')
      return jsonResponse({ cancelled: true, noshow: null })
    }

    // 5b. Annulation confirmée (le déclencheur trg_update_bookings_count tient les compteurs du créneau).
    const isLateCancellation = outcome.isLateCancel
    const lateCancelHours = outcome.lateCancelHours
    const slotStart = new Date(outcome.startsAt)

    // GYM-238 — identité de la salle, lue UNE fois : jusqu'à deux emails.
    const gym = await loadGymBranding(admin, outcome.gymId)

    // Libellés seulement (activité, coach) : une lecture illisible donne le repli 'Cours', jamais un échec.
    const { slot } = await readSlotForBooking(admin, outcome.slotId, 'activities(name), coaches(name)')

    // Les embeds to-one sont typés en TABLEAU par le client généré alors que PostgREST
    // renvoie un objet : le cast direct ne compilait pas — `deno check` échouait sur ces
    // deux lignes AVANT ce lot. On tolère les deux formes, comme partout ailleurs.
    const embedOne = <T,>(v: unknown): T | null =>
      Array.isArray(v) ? ((v[0] as T | undefined) ?? null) : ((v as T | null) ?? null)
    const activityName = embedOne<{ name: string }>(slot?.activities)?.name ?? 'Cours'
    const coachName = embedOne<{ name: string }>(slot?.coaches)?.name ?? ''
    // GYM-229 — pas de coach, pas de ligne. Une activité en accès libre (Open Gym) n'en a
    // aucun : un libellé « Coach » suivi d'un blanc n'informe de rien et se lit comme une
    // donnée manquante. Le bloc entier disparaît, libellé compris.
    // (Ces emails n'ont pas de version texte — Resend ne reçoit qu'un champ `html`.)
    const coachLine = coachName
      ? `<p style="color:#9A9890;">Coach: ${coachName}</p>`
      : ''
    const dateStr = slotStart.toLocaleDateString('fr-BE', { timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long' })
    const timeStr = slotStart.toLocaleTimeString('fr-BE', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' })

    // Get profile for emails
    const { data: profile } = await admin
      .from('profiles')
      .select('id, email, first_name, gym_id')
      .eq('id', user.id)
      .single()

    let noshowResult: { level: string; count?: number; hours?: number; until?: string } | null = null

    // 7. GYM-218 — Sanction de l'annulation tardive : politique DU GYM, plus de seuils
    //    en dur. Les trois paliers (1 avertissement, 48 h, 336 h) et leur enchaînement
    //    étaient écrits ici ; ils vivent désormais dans public.apply_noshow_penalty, la
    //    MÊME règle que celle appliquée aux no-shows constatés (GYM-175). Réécrire
    //    l'escalade en TypeScript aurait créé une seconde implémentation, qui aurait
    //    divergé au premier ajustement — le défaut même que ce lot corrige.
    //
    //    La fonction est atomique : compteur, pénalité et suspension dans une seule
    //    transaction, là où ce bloc faisait trois écritures séparées.
    // GYM-428 (Q2) — jamais de pénalité sur un cours gratuit ; `is_late_cancel` reste fidèle aux faits.
    const penaltyApplies = !!profile && shouldApplyPenalty({ isLateCancellation, isSlotPassed: outcome.slotPassed, hasProfile: true, isFree: outcome.isFree })
    if (profile && penaltyApplies) {
      const { data: penalty, error: penaltyError } = await admin.rpc('apply_noshow_penalty', {
        p_member_id: user.id,
        p_gym_id: profile.gym_id,
        p_booking_id: bookingId,
        // Libellé tel qu'il s'affichera dans l'historique, majuscule comprise : la
        // casse est décidée ICI, la fonction SQL ne la devine pas (cf. en-tête de
        // la migration gym218_apply_noshow_penalty).
        p_incident_label: 'Annulation tardive',
      })

      if (penaltyError) {
        // L'annulation elle-même est déjà enregistrée et la place rendue à la liste
        // d'attente : on ne la défait pas parce que la sanction a échoué. Mais l'échec
        // est LOGGÉ, jamais avalé (leçon GYM-204 : un silence a masqué un défaut des mois).
        console.error('[cancel-booking] apply_noshow_penalty failed:', penaltyError)
      } else {
        const p = penalty as {
          applied?: boolean
          type?: string | null
          count?: number
          suspension_hours?: number | null
          suspended_until?: string | null
        } | null

        if (p?.applied) {
          const isSuspension = p.type === 'suspension'
          noshowResult = isSuspension
            ? { level: 'suspension', count: p.count, hours: p.suspension_hours ?? undefined, until: p.suspended_until ?? undefined }
            : { level: 'warning', count: p.count }

          if (resendKey && profile.email) {
            // Les libellés d'e-mail sont dérivés de la sanction RÉELLEMENT appliquée :
            // annoncer « 48h » ou « 2 semaines » en dur mentirait dès qu'une salle
            // configure autre chose.
            const untilStr = p.suspended_until
              ? new Date(p.suspended_until).toLocaleDateString('fr-BE', { timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
              : ''
            if (isSuspension) {
              await sendEmail(gym, resendKey, profile.email,
                // GYM-238 — l'objet portait « Dopamine » en dur : il porte le nom de la salle.
                `Compte suspendu — ${gym.name}`,
                emailHtml(gym, 'Compte suspendu',
                  `<p style="color:#6B6861;">Votre annulation pour <strong>${activityName}</strong> (${dateStr} à ${timeStr}) est intervenue moins de ${lateCancelHours}h avant le début du cours : elle est traitée comme une absence.</p><p style="color:#6B6861;">Votre compte est suspendu jusqu'au <strong>${untilStr}</strong>. Vous ne pourrez pas réserver pendant cette période.</p>`))
            } else {
              await sendEmail(gym, resendKey, profile.email,
                'Annulation tardive — avertissement',
                emailHtml(gym, 'Annulation tardive',
                  `<p style="color:#6B6861;">Votre annulation pour <strong>${activityName}</strong> (${dateStr} à ${timeStr}) est intervenue moins de ${lateCancelHours}h avant le début du cours : elle est traitée comme une absence, et la séance n'est pas re-créditée.</p><p style="color:#6B6861;">Ceci est un <strong>avertissement</strong>. En cas de récidive, votre compte pourra être suspendu.</p>`))
            }
          }
        } else {
          // Sous le 1er seuil de la salle : compteur incrémenté, aucune sanction.
          noshowResult = { level: 'none', count: p?.count }
        }
      }
    }

    // ═══ 8. GYM-281 — NOTIFIER AUTANT DE MEMBRES QU'IL Y A DE PLACES ═══════════════
    // UN appel à notify_waitlist_for_free_seats : la fonction SQL calcule les places RÉELLEMENT
    // libres (capacité − confirmés − fenêtres ouvertes), prend le verrou du créneau et délègue chaque
    // notification à notify_next_in_waitlist (filtre waitlist_notified_at IS NULL ; même brique que
    // confirm-waitlist et le cron expire_waitlist_confirmations). L'envoi passe par le Vault.
    // Appelé APRÈS la transaction cancel_booking_atomic, sur le chemin confirmé seulement : une sortie
    // de file ne libère aucune place. Best-effort : une notification manquée ne défait pas l'annulation.
    const { data: notifyResult, error: notifyError } = await admin
      .rpc('notify_waitlist_for_free_seats', { p_slot_id: outcome.slotId })

    if (notifyError) {
      console.error('[cancel-booking] notify_waitlist_for_free_seats failed (non-blocking):',
        JSON.stringify({ slot_id: outcome.slotId, message: notifyError.message }))
    } else {
      console.log('[cancel-booking] waitlist notified:', JSON.stringify(notifyResult))
    }

    // 9. Cancellation confirmation email
    if (resendKey && profile?.email) {
      // Un avertissement séparé n'est parti que si la pénalité a RÉELLEMENT produit une sanction
      // (RPC en erreur ou sous le 1er seuil : rien n'a été envoyé).
      const lateWarning = (noshowResult?.level === 'warning' || noshowResult?.level === 'suspension')
        ? '<p style="color:#EF4444;font-weight:bold;margin-top:16px;">Annulation tardive détectée, voir l\'avertissement séparé.</p>'
        : ''
      await sendEmail(gym, resendKey, profile.email,
        `Réservation annulée — ${activityName}`,
        emailHtml(gym, 'Réservation annulée',
          `<p style="color:#6B6861;"><strong>${activityName}</strong></p><p style="color:#6B6861;">${dateStr} à ${timeStr}</p>${coachLine}${lateWarning}`))
    }

    console.log('[cancel-booking] Success — late:', isLateCancellation, 'noshow:', noshowResult?.level ?? 'none')
    return jsonResponse({ cancelled: true, noshow: noshowResult })
  } catch (err) {
    console.error('[cancel-booking] Uncaught error:', err)
    return errorResponse(500, 'Erreur interne', 'INTERNAL_ERROR')
  }
})
