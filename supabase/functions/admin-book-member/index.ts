// GYM-226 — Inscription d'un membre à un cours FUTUR par le gérant (gym_admin / super_admin).
//
// POURQUOI UNE FONCTION DÉDIÉE PLUTÔT QUE create-booking.
// create-booking est le chemin LIBRE-SERVICE : le membre se réserve lui-même. Toute sa
// sécurité tient en une phrase — « le sujet de la réservation EST le porteur du jeton » —
// et chacune de ses gardes lit `user.id`. Ici l'acteur et le sujet sont deux personnes
// différentes : le gérant agit pour un tiers. Y greffer un `member_id` optionnel obligerait
// à faire diverger l'identité du sujet de celle de l'appelant dans une dizaine d'endroits
// d'une fonction qui est, à ce jour, LE SEUL chemin de réservation en production (iOS).
// Le dépôt tranche déjà ainsi : admin-create-member, admin-update-member, admin-sell-plan
// et admin-lift-suspension sont autant de fonctions `admin-*` distinctes de leur pendant
// membre, toutes en service_role, toutes avec gym_id lu sur le profil de l'appelant.
//
// ⚠️ SÉPARER LES FONCTIONS N'EST PAS ASSOUPLIR LES RÈGLES. Les gardes de create-booking
// sont rejouées ici UNE PAR UNE et DANS LE MÊME ORDRE, via _shared/booking-guards.ts (les
// lectures sont littéralement le même code). Ce qui change relève de l'acteur, pas de la
// règle : contrôle de rôle en tête, et refus d'un créneau PASSÉ.
//
// 🔴 21/09 — LE QUOTA DE MEMBRES A ÉTÉ RETIRÉ DES DEUX CHEMINS À LA FOIS, et cette
// simultanéité EST la règle : ce module existe pour que les deux ne divergent jamais. Le
// retirer d'un seul aurait rendu une salle au-delà de sa limite réservable par son gérant
// et pas par ses membres — une asymétrie que personne n'aurait su expliquer au comptoir.
//
// ⚠️ CE N'EST PAS LE WALK-IN. mark-attendance action 'walkin' inscrit ET pointe présent un
// membre debout au comptoir, pour un cours en cours. L'appliquer à un cours de la semaine
// prochaine marquerait quelqu'un « présent » à un cours qui n'a pas eu lieu. Cette fonction
// ne pointe RIEN : elle crée une réservation, comme l'app membre le ferait.
//
// DÉCISION PRODUIT (Antoine, 14/08) : le plafond de réservations (GYM-196) S'APPLIQUE aussi
// quand c'est le gérant qui inscrit — « sinon la règle ne veut plus rien dire ». C'est la
// différence assumée avec le walk-in, qui l'omet volontairement (le membre y est
// physiquement présent). Le refus est explicite ; il n'existe aucun contournement silencieux.
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
// GYM-238 — chrome des emails composée depuis nexxia_gyms.
import { loadGymBranding, emailSender, emailShell, type GymBranding } from '../_shared/gym-branding.ts'
// GYM-391 — la ligne de la boîte de réception et le push, en un seul geste.
import { notifier, textes } from '../_shared/notify.ts'
import {
  buildCreateBookingRpcParams,
  countFutureConfirmedBookings,
  getMaxActiveBookings,
  hasAccessRights,
  hasAvailableCredits,
  readSlotForBooking,
} from '../_shared/booking-guards.ts'
import { classifyAdminRpcOutcome, evaluateAdminBookingGuards } from './logic.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const RESEND_KEY = Deno.env.get('RESEND_API_KEY') ?? ''

interface BookMemberRequest {
  slot_id?: string
  member_id?: string
  /** Le gérant a VU que le cours est complet et accepte la liste d'attente (cf. FULL). */
  allow_waitlist?: boolean
  /**
   * GYM-231 — le gérant a VU que le cours est complet et choisit d'inscrire QUAND MÊME,
   * dans la limite de activities.max_overbook.
   *
   * ⚠️ N'EXISTE QUE SUR CE CHEMIN. create-booking (app membre) n'a pas d'équivalent : un
   * cours complet reste complet côté membre, et la liste d'attente reste sa seule issue.
   * Le dépassement est un pouvoir du gérant, pas une fonctionnalité du produit.
   */
  allow_overbook?: boolean
  /**
   * GYM-231 — motif OBLIGATOIRE du dépassement. Un dépassement n'est pas une erreur à
   * corriger, c'est une décision qui engage la responsabilité du gérant : elle doit rester
   * relisible (qui, quand, sur qui, pourquoi). Même exigence qu'à la levée de suspension
   * (GYM-204), et même refus net si le motif manque.
   */
  overbook_reason?: string
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function errorResponse(status: number, code: string, message?: string) {
  return jsonResponse({ error: true, code, message: message ?? code }, status)
}

// L'embed to-one (activities, coaches) est typé en TABLEAU par le client généré ; à
// l'exécution PostgREST renvoie un objet unique. Même contournement que mark-attendance :
// passer par unknown, puis tolérer les deux formes.
function embeddedName(rel: unknown, fallback: string): string {
  const value = rel as { name?: string } | { name?: string }[] | null
  const one = Array.isArray(value) ? value[0] ?? null : value
  return one?.name ?? fallback
}

/**
 * GYM-231 — marge de dépassement de l'activité embarquée, même contournement de typage.
 *
 * ⚠️ REPLI SUR 0, JAMAIS SUR AUTRE CHOSE : une activité lue avant la migration GYM-231, ou
 * un embed absent, doit donner « capacité dure ». Tout autre repli ouvrirait un dépassement
 * que personne n'a paramétré.
 */
function embeddedMaxOverbook(rel: unknown): number {
  const value = rel as { max_overbook?: number } | { max_overbook?: number }[] | null
  const one = Array.isArray(value) ? value[0] ?? null : value
  const raw = one?.max_overbook
  return typeof raw === 'number' && raw > 0 ? raw : 0
}

// Confirmation au membre — MÊME courrier que le libre-service (create-booking).
//
// ⚠️ L'EMAIL N'EST PAS UN DÉTAIL SUR CE CHEMIN. GYM-226 existe pour les membres qui ne
// peuvent PAS utiliser l'app (Android, publication à ~3 semaines) : ils n'ont ni écran de
// réservation ni notification push. Le mail est leur seule trace de l'inscription.
// Best-effort et jamais bloquant : la réservation est faite, un mail perdu ne l'annule pas.
async function notifyMember(
  gym: GymBranding,
  // 🔴 GYM-317 — PARAMÈTRE AJOUTÉ. Le corps de cette fonction lisait `slot.gym_id`, or
  // `slot` n'a jamais été un paramètre : aucun identifiant de salle n'était en portée ici,
  // et `GymBranding` n'en porte pas (name, slug, adresse, couleurs — pas d'`id`). Il n'y
  // avait donc rien à corriger sur place : la valeur doit ENTRER. Elle vient de `gymId`,
  // lu sur le PROFIL de l'appelant et déjà validé, la même source que `loadGymBranding`
  // juste au-dessus de l'appel.
  gymId: string,
  // GYM-391 — le client service_role, pour écrire la ligne de la boîte de réception.
  admin: SupabaseClient,
  member: { id: string; email: string | null; first_name: string | null; push_token: string | null },
  activityName: string,
  coachName: string,
  startsAt: string,
  ref: { bookingId: string; slotId: string },
) {
  const startDate = new Date(startsAt)
  const dateStr = startDate.toLocaleDateString('fr-BE', {
    timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long',
  })
  const timeStr = startDate.toLocaleTimeString('fr-BE', {
    timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit',
  })

  // GYM-391 — le push qui partait d'ici passe par l'aide partagée : elle l'envoie ET écrit
  // la ligne de la boîte de réception. Un membre sans jeton a donc sa ligne lui aussi.
  await notifier(admin, {
    gymId,
    memberId: member.id,
    type: 'booking_confirmed',
    ...textes.inscriptionParLaSalle({ activite: activityName, jour: dateStr, heure: timeStr }),
    data: { booking_id: ref.bookingId, slot_id: ref.slotId, booked_by_gym: true },
    pushToken: member.push_token,
  })

  if (RESEND_KEY && member.email) {
    const greeting = member.first_name ? `Bonjour ${member.first_name},` : 'Bonjour,'
    // GYM-229 — pas de coach, pas de ligne. Une activité en accès libre (Open Gym) n'en a
    // aucun : un libellé « Coach » suivi d'un blanc n'informe de rien et se lit comme une
    // donnée manquante. Le bloc entier disparaît, libellé compris.
    // (Cet email n'a pas de version texte — Resend ne reçoit qu'un champ `html`.)
    const coachLine = coachName
      ? `<p style="color:#9A9890;margin:0 0 4px;">Coach: ${coachName}</p>`
      : ''
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESEND_KEY}` },
      body: JSON.stringify({
        from: emailSender(gym),
        to: member.email,
        subject: `Réservation confirmée — ${activityName}`,
        html: emailShell(gym, {
          title: 'Réservation confirmée',
          width: 480,
          bodyHtml:
            `<p style="color:#9A9890;font-size:13px;margin:0 0 16px;">${greeting}</p>` +
            `<p style="color:#3D3B36;font-size:14px;line-height:1.6;margin:0 0 16px;">Ta salle t'a inscrit à ce cours :</p>` +
            `<p style="color:#6B6861;margin:0 0 8px;"><strong>${activityName}</strong></p>` +
            `<p style="color:#6B6861;margin:0 0 4px;">${dateStr} à ${timeStr}</p>` +
            coachLine +
            `<p style="color:#9A9890;font-size:12px;margin:24px 0 0;">Tu ne peux pas venir ? Préviens l'accueil de ta salle.</p>`,
          ctaLabel: 'Voir ma réservation',
          ctaPath: 'bookings',
        }),
      }),
    }).catch((e) => console.error('[admin-book-member] email error:', e))
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, serviceKey)

    // ── GARDE 0 (propre au chemin gérant) — auth appelant + rôle. ──────────────
    // Absente de create-booking, où l'appelant EST le sujet. Ici elle est la première
    // chose vérifiée : sans elle, n'importe quel membre inscrirait n'importe qui.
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
    // gym_id lu sur le PROFIL de l'appelant, JAMAIS du body : isolation multi-tenant
    // (même règle que mark-attendance et admin-lift-suspension).
    if (!adminProfile.gym_id) return errorResponse(400, 'NO_GYM', 'Aucune salle associée à ce compte')
    const gymId = adminProfile.gym_id as string

    const body = await req.json().catch(() => null) as BookMemberRequest | null
    const slotId = body?.slot_id
    const memberId = body?.member_id
    if (!slotId) return errorResponse(400, 'MISSING_SLOT_ID', 'slot_id requis')
    if (!memberId) return errorResponse(400, 'MISSING_MEMBER_ID', 'member_id requis')

    // ── GYM-231 — intention de dépassement, contrôlée AVANT tout effet de bord. ─
    // Le motif est exigé ICI, et pas au moment du journal : sans lui, la réservation
    // serait déjà créée quand on s'en apercevrait, et il n'y aurait plus qu'à choisir
    // entre la défaire ou la laisser sans trace. Aucun des deux n'est acceptable.
    const forcing = body?.allow_overbook === true
    const overbookReason = (body?.overbook_reason ?? '').trim()
    if (forcing && !overbookReason) {
      return errorResponse(400, 'OVERBOOK_REASON_REQUIRED', 'Motif obligatoire pour un dépassement')
    }

    // ── GARDES 1 à 7 — GYM-428 : lecture du sujet, puis toutes les décisions dans logic.ts. ──
    // Ordre : membre (introuvable, salle, rôle, supprimé), créneau (introuvable, salle),
    // SUSPENDED, créneau annulé, passé, téléphone (cours gratuit), doublon, plafond (GYM-196),
    // droits ou crédits (GYM-63), PAYMENT_REQUIRED. Le suspendu garde son refus ferme, porteur
    // de `suspended_until` : le dashboard propose admin-lift-suspension (GYM-204).
    //
    // `isFree` vient UNIQUEMENT de `readSlotForBooking` (service_role), jamais du body. La
    // salle du membre et celle du créneau sont comparées à la salle du PROFIL du gérant avant
    // toute décision de gratuité : la garde WRONG_GYM de la RPC est neutralisée ici
    // (p_gym_id = slot.gym_id), ce contrôle ne doit donc jamais sauter.
    //
    // bookings_count : occupation courante, consignée au journal (cf. plus bas). Lue ici,
    // AVANT l'insert, sinon le trigger trg_update_bookings_count l'aura déjà incrémentée.
    // GYM-231 — max_overbook : la marge de dépassement de l'ACTIVITÉ, pour DIRE au gérant, dans
    // le refus FULL, si « inscrire quand même » existe. L'autorité reste la RPC (relue sous verrou).
    const { data: member } = await admin
      .from('profiles')
      .select('id, gym_id, role, deleted_at, suspended_until, phone, first_name, last_name, email, push_token')
      .eq('id', memberId)
      .single()

    const decision = await evaluateAdminBookingGuards({ gymId, member }, {
      readSlot: () => readSlotForBooking(
        admin,
        slotId,
        'starts_at, ends_at, capacity, bookings_count, status, activities(name, max_overbook, requires_coach), coaches(name)',
      ),
      findExisting: async () => {
        const { data: existingRows } = await admin
          .from('bookings')
          .select('id, status')
          .eq('member_id', memberId)
          .eq('slot_id', slotId)
          .limit(1)
        return existingRows?.[0] ?? null
      },
      getMaxActiveBookings: (g) => getMaxActiveBookings(admin, g),
      countFutureConfirmed: () => countFutureConfirmedBookings(admin, memberId),
      hasAccessRights: (g) => hasAccessRights(admin, memberId, g),
      hasAvailableCredits: (g) => hasAvailableCredits(admin, memberId, g),
    })
    if (decision.kind === 'refuse') return jsonResponse(decision.body, decision.status)

    // Redondant avec la décision (membre absent refusé là-bas) : sert au typage.
    if (!member) return errorResponse(404, 'MEMBER_NOT_FOUND', 'Membre introuvable')
    const { slot, existingBooking, guards, hasSubscription } = decision
    // Réservation annulée : sa ligne est RÉACTIVÉE (pas dupliquée) par la RPC.


    // ── CAPACITÉ + INSERTION + DÉBIT — create_booking_atomic (GYM-70). ─────────
    // Verrou FOR UPDATE sur la ligne du créneau, COUNT live des confirmées sous verrou,
    // insertion ou réactivation, débit FIFO du crédit dans LA MÊME transaction
    // (NO_CREDIT annule tout). Aucun de ces contrôles n'est rejoué ici : la RPC est
    // l'autorité sur la dernière place.
    //
    // GYM-231 — `p_allow_overbook` est le SEUL paramètre ajouté, et il n'est vrai que si le
    // gérant l'a demandé avec un motif (contrôlé plus haut). La RPC reste l'autorité : elle
    // relit activities.max_overbook SOUS LE VERROU, donc une marge modifiée entre-temps est
    // celle qui s'applique, pas celle qu'on a lue pour l'affichage.
    //
    // ⚠️ LA MARGE ÉPUISÉE REVIENT EN 'full', comme un cours complet ordinaire : le chemin
    // liste d'attente ci-dessous fonctionne alors sans rien savoir du dépassement.
    const overbookMargin = embeddedMaxOverbook(slot.activities)

    // Compte de la liste d'attente relevé AVANT la RPC quand le gérant force : c'est la
    // donnée du POINT D'ÉQUITÉ (des membres attendent leur tour depuis plus longtemps), et
    // elle doit être celle du MOMENT DE LA DÉCISION. Après l'inscription, elle a pu bouger.
    let waitlistAtDecision: number | null = null
    if (forcing) {
      const { count } = await admin
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .eq('slot_id', slotId)
        .eq('status', 'waitlisted')
      waitlistAtDecision = count ?? 0
    }

    const { data: rpcResult, error: rpcError } = await admin.rpc(
      'create_booking_atomic',
      buildCreateBookingRpcParams({
        memberId,
        slotId,
        gymId,
        hasSubscription,
        existingBookingId: existingBooking?.status === 'cancelled' ? existingBooking.id : null,
        guards,
        // Seul le gérant passe p_allow_overbook, et seulement s'il le demande (motif contrôlé plus haut).
        allowOverbook: forcing ? true : undefined,
      }),
    )

    // not_free testé en premier (409), jamais de nouvelle tentative avec p_expect_free = false.
    const outcome = classifyAdminRpcOutcome(rpcResult, rpcError)
    if (outcome.kind === 'refuse') {
      if (rpcError && outcome.body.code === 'BOOKING_FAILED') {
        console.error('[admin-book-member] create_booking_atomic failed:', rpcError)
      }
      return jsonResponse(outcome.body, outcome.status)
    }


    // ── COMPLET → on PROPOSE la liste d'attente, on ne l'impose jamais. ────────
    // Différence assumée avec create-booking, qui bascule en liste d'attente sans rien
    // demander : là-bas le membre décide pour lui-même et voit sa position. Ici le gérant
    // décide POUR QUELQU'UN D'AUTRE — inscrire d'office en liste d'attente quelqu'un qui
    // croit avoir sa place serait lui promettre un cours qu'il n'a pas. Premier appel :
    // refus porteur de la position qu'il OCCUPERAIT. Second appel, si le gérant confirme :
    // allow_waitlist = true.
    if (rpcResult?.status === 'full') {
      const { count: waitlistCount } = await admin
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .eq('slot_id', slotId)
        .eq('status', 'waitlisted')

      const position = (waitlistCount ?? 0) + 1

      if (!body?.allow_waitlist) {
        return jsonResponse({
          error: true,
          code: 'FULL',
          message: 'Créneau complet',
          waitlist_position: position,
          // ── GYM-231 — de quoi rendre DEUX issues, et pas une. ──────────────
          // `overbook_allowed` dit si l'option « inscrire quand même » existe SUR CE
          // COURS. Faux → la modale n'affiche que la liste d'attente : proposer un bouton
          // que la base refusera serait pire que de ne rien proposer.
          //
          // ⚠️ FAUX AUSSI QUAND LE GÉRANT VIENT DE FORCER ET QUE LA MARGE EST ÉPUISÉE :
          // `forcing` est vrai, la RPC a quand même répondu 'full', donc les places
          // supplémentaires sont prises elles aussi. Réafficher le bouton inviterait à
          // rejouer un geste déjà refusé.
          overbook_allowed: overbookMargin > 0 && !forcing,
          overbook_margin: overbookMargin,
          // LE POINT D'ÉQUITÉ. Forcer l'inscription d'un tiers quand des membres
          // attendent déjà leur tour est INÉQUITABLE : le gérant doit le savoir AVANT de
          // trancher, pas le découvrir après. Le nombre est donné brut, la modale en tire
          // l'avertissement et propose de promouvoir le premier de la file.
          waitlist_count: waitlistCount ?? 0,
          capacity: slot.capacity,
          booked: slot.bookings_count ?? null,
        }, 409)
      }

      // Chemin liste d'attente — AUCUN débit de crédit (comme create-booking : le crédit
      // ne part qu'à la confirmation du siège, via promote_waitlist_atomic).
      //
      // ═══ GYM-280 — MÊME CORRECTIF QUE create-booking ═════════════════════════════
      // La position était calculée ici aussi par `(count) + 1` hors verrou, avec le même
      // défaut sous charge. `waitlist_join_atomic` la calcule sous le verrou de la ligne
      // du créneau, et gère la réactivation d'une réservation annulée.
      //
      // ⚠️ L'UX EN DEUX TEMPS DE GYM-231 EST PRÉSERVÉE, ET C'EST POUR ÇA QUE LA RPC
      // N'INSCRIT PAS D'OFFICE : on n'arrive ici que si `allow_waitlist` est vrai,
      // c'est-à-dire après que le gérant a confirmé. Le premier appel, lui, s'est arrêté
      // au 409 ci-dessus. Faire inscrire par `create_booking_atomic` — l'arbitrage
      // initial du ticket — aurait inscrit le membre dès le premier appel, sans que le
      // gérant l'ait voulu.
      const { data: wlResult, error: wlError } = await admin.rpc('waitlist_join_atomic', {
        p_member_id: memberId,
        p_slot_id: slotId,
        p_gym_id: gymId,
        p_existing_booking_id: existingBooking?.status === 'cancelled' ? existingBooking.id : null,
      })

      let booking = null
      let insertErr = wlError
      if (!wlError && wlResult?.booking_id) {
        const res = await admin.from('bookings').select().eq('id', wlResult.booking_id as string).single()
        booking = res.data; insertErr = res.error
      }

      if (insertErr) {
        console.error('[admin-book-member] waitlist insert failed:', insertErr)
        return errorResponse(500, 'BOOKING_FAILED', insertErr.message)
      }

      // ⚠️ LA POSITION RENDUE EST CELLE DE LA RPC, pas celle du `count` d'aperçu calculé
      // plus haut pour le 409. Les deux peuvent différer si quelqu'un s'est inscrit
      // entre-temps — et c'est la valeur écrite en base qui fait foi.
      return jsonResponse({ booking, status: 'waitlisted', position: wlResult?.position ?? position })
    }

    // ── CONFIRMÉ ──────────────────────────────────────────────────────────────
    const activityName = embeddedName(slot.activities, 'Cours')
    const coachName = embeddedName(slot.coaches, '')

    // Journal — inscrire quelqu'un consomme son crédit : le geste doit être retrouvable,
    // au même titre qu'une vente au comptoir ou qu'une levée de suspension.
    // Best-effort : la réservation est faite, on ne la défait pas parce que le journal a
    // échoué — mais l'échec est loggé, jamais avalé.
    //
    // ⚠️ action_type EST CONTRAINT PAR UN CHECK EN BASE (vérifié en production) :
    //   booking_create, booking_cancel, booking_checkin, subscription_freeze,
    //   subscription_credit_add, subscription_cancel, subscription_extend,
    //   noshow_penalty_lift, session_gift, profile_update, password_reset,
    //   push_notification_send.
    // Toute autre valeur fait ÉCHOUER l'insert — et ici l'échec est best-effort, donc
    // SILENCIEUX : la trace serait perdue sans que personne ne le voie. C'est exactement
    // ce qui serait arrivé avec 'booking_created_by_admin'.
    //
    // 'booking_create' convient sans élargir le CHECK : toute ligne de gym_admin_actions
    // vient PAR NATURE du gérant (admin_id est NOT NULL), un suffixe _by_admin n'ajouterait
    // rien. Ce qui distingue cette inscription-ci vit dans `metadata`, à quoi la colonne
    // sert — même usage que admin-lift-suspension.
    const { error: logError } = await admin.from('gym_admin_actions').insert({
      gym_id: gymId,
      admin_id: user.id,
      target_id: memberId,
      action_type: 'booking_create',
      metadata: {
        // Redondant avec target_id, et c'est voulu : la ligne se lit seule, sans avoir à
        // savoir que « la cible d'une inscription » désigne le membre inscrit.
        member_id: memberId,
        slot_id: slotId,
        booking_id: rpcResult.booking_id,
        starts_at: slot.starts_at,
        // Occupation AU MOMENT DE L'INSCRIPTION, relevée avant l'insert : c'est ce qui
        // permet de relire la décision plus tard (« le gérant a-t-il inscrit quelqu'un
        // dans un cours déjà plein à 9/10 ? »). Après coup, la donnée est perdue — le
        // compteur aura bougé.
        capacity: slot.capacity,
        booked_before: slot.bookings_count ?? null,
        credit_debited: rpcResult.credit_debited ?? false,
        // ── GYM-231 — ce qui fait d'une ligne de journal la trace d'une DÉCISION. ──
        // `overbooked` vient de la RPC, pas d'un calcul refait ici : elle seule sait, sous
        // verrou, si la place accordée était au-delà de la capacité. Recalculer dehors
        // donnerait une valeur déjà périmée.
        //
        // Les trois champs ne sont écrits que sur un dépassement réel : une inscription
        // ordinaire ne doit pas porter un `overbook_reason: null` qui laisserait croire
        // qu'on a omis de le demander.
        ...(rpcResult.overbooked === true
          ? {
              overbooked: true,
              overbook_reason: overbookReason,
              // Combien attendaient au moment de la décision — la relecture d'équité :
              // « le gérant a-t-il ajouté un tiers alors que 3 personnes attendaient ? »
              waitlist_count_at_decision: waitlistAtDecision,
            }
          : {}),
      },
    })
    if (logError) {
      console.error('[admin-book-member] journal insert failed (non-blocking):', {
        member_id: memberId, admin_id: user.id, error: logError.message,
      })
    }

    // Identité de la salle lue ici : `gymId` vient du PROFIL de l'appelant, déjà validé.
    const gym = await loadGymBranding(admin, gymId)
    await notifyMember(
      gym, gymId, admin,
      {
        id: memberId,
        email: member.email as string | null,
        first_name: member.first_name as string | null,
        push_token: member.push_token as string | null,
      },
      activityName, coachName, slot.starts_at as string,
      { bookingId: rpcResult.booking_id as string, slotId },
    ).catch((e) => console.error('[admin-book-member] notifyMember uncaught:', e))

    return jsonResponse({
      status: 'confirmed',
      booking_id: rpcResult.booking_id,
      credit_debited: rpcResult.credit_debited ?? false,
      activity: activityName,
      coach: coachName,
      starts_at: slot.starts_at,
      // GYM-231 — le dashboard doit pouvoir DIRE « inscrit en dépassement », pas seulement
      // « inscrit » : c'est une place au-delà de la capacité annoncée, le gérant vient de
      // l'accorder et son toast doit le refléter.
      overbooked: rpcResult.overbooked === true,
      // ⚠️ LA TRACE A ÉCHOUÉ, ET ON LE DIT. Le journal est best-effort — on ne défait pas
      // une réservation faite parce qu'un INSERT de log a échoué. Mais sur un dépassement,
      // perdre la trace, c'est perdre la justification d'une décision : l'avaler
      // silencieusement serait exactement le défaut que GYM-226 a documenté. Le dashboard
      // en avertit le gérant, à lui de reporter la décision ailleurs.
      log_failed: rpcResult.overbooked === true && logError !== null,
    })
  } catch (err) {
    console.error('[admin-book-member] uncaught:', err)
    return errorResponse(500, 'SERVER_ERROR', (err as Error).message)
  }
})
