// GYM-226 — LES GARDES D'UNE RÉSERVATION, une seule fois.
//
// POURQUOI CE MODULE EXISTE. Le dashboard obtient un second chemin de réservation
// (admin-book-member : le GÉRANT inscrit un tiers à un cours futur) à côté du chemin
// libre-service existant (create-booking : le MEMBRE se réserve lui-même). Les deux
// posent EXACTEMENT les mêmes questions à la base — abonnement encore ouvrant, crédit
// disponible, plafond de réservations à venir — et seule l'identité du sujet change.
//
// Recopier ces lectures dans la nouvelle fonction, c'était accepter qu'elles
// divergent au premier ajustement. Le dépôt en a déjà fait les frais : GYM-191 a dû
// rattraper le prédicat « abonnement encore valide » dans QUATRE Edge Functions parce
// qu'il y avait été dupliqué (cf. _shared/active-subscription.ts, dont ce module est le
// prolongement direct).
//
// ⚠️ CE MODULE ÉTAIT UNE EXTRACTION PURE — chaque fonction reproduisait à l'identique la
// requête de create-booking, sans qu'aucune règle ne soit ajoutée, retirée ni assouplie.
// CE N'EST PLUS VRAI DEPUIS LE 21/09, et il faut le lire ici plutôt que le découvrir :
// `checkMemberQuota` (le quota de MEMBRES du plan, rejoué à chaque réservation) a été
// RETIRÉ des deux chemins. Le pourquoi tient sous le bloc `getMaxActiveBookings`
// ci-dessous ; en une phrase : cette garde ne protégeait pas l'entrée de la salle, elle
// en fermait la sortie à des membres qui avaient déjà payé.
//
// Les trois autres lectures, elles, restent à l'identique — abonnement ouvrant, crédit
// disponible, réservations à venir. Le chemin membre, seul chemin de réservation en
// production sur iOS, ne change sur AUCUNE de ces trois.
import { SupabaseClient } from 'npm:@supabase/supabase-js@2.110.7'
import { ACCESS_SUBSCRIPTION_STATUSES, accessFilterAt, type AccessSlot } from './active-subscription.ts'

/**
 * GYM-196 — LE PLAFOND DE RÉSERVATIONS SIMULTANÉES de la salle. `null` = aucune limite.
 *
 * ╔═══════════════════════════════════════════════════════════════════════════════════════╗
 * ║  🔴 CE QUI A ÉTÉ RETIRÉ ICI : `checkMemberQuota` — le quota de MEMBRES à la           ║
 * ║  RÉSERVATION. Décision produit (Antoine, 21/09) : « on ne casse jamais ce qu'un       ║
 * ║  membre a déjà payé ».                                                                ║
 * ╚═══════════════════════════════════════════════════════════════════════════════════════╝
 *
 * La limite de membres d'un plan Viniz borne l'ARRIVÉE d'un nouveau membre. Elle n'a
 * jamais eu à borner la RÉSERVATION d'un membre déjà présent — et la rejouer ici produisait
 * exactement le contraire de ce que le plan facture :
 *
 *   1. 🔴 UNE SALLE AU-DELÀ DE SA LIMITE BLOQUAIT TOUS SES MEMBRES. Une salle de 40 membres
 *      retombée en Free (15) ne refusait pas le 41ᵉ arrivant — elle refusait les 40 déjà
 *      là, y compris les abonnés en cours. Et leurs prélèvements SEPA, eux, continuaient :
 *      aucun webhook de renouvellement ne regarde le plan de la salle. DÉBITÉ ET BLOQUÉ.
 *
 *   2. 🔴 ELLE LISAIT LA COLONNE `nexxia_gyms.plan`, PAS LE PLAN EFFECTIF. Elle ignorait
 *      donc l'essai : le jour où l'essai de 14 jours s'allume, une salle de plus de 15
 *      membres en essai Pro aurait été bloquée PENDANT son essai, par la colonne `free`
 *      qu'elle porte encore. Les quatre gardes d'arrivée, elles, lisent bien le plan
 *      effectif (vérifié en base, cf. recette) : cette lecture-ci était la seule fausse.
 *
 *   3. 🔴 `>=` SUR UN CHEMIN QUI N'AJOUTE PERSONNE. Une salle Free à EXACTEMENT 15 membres
 *      — le nombre que le plan AUTORISE — ne pouvait plus rien réserver. Sur une garde
 *      d'arrivée, `>=` est juste (on refuse le 16ᵉ). Ici il n'y a pas de 16ᵉ : le membre
 *      est déjà compté dans les 15. Ce défaut-là ne se corrige pas, il disparaît avec le
 *      contrôle.
 *
 * ⚠️ LES QUATRE GARDES D'ARRIVÉE SUFFISENT, et elles comptent déjà sur `member_gyms` avec
 * le MÊME prédicat, à la lettre (GYM-102 / GYM-283 / GYM-338 / GYM-348) :
 *     handle_new_user · admin-create-member · join_gym_self_serve · invite-team-member
 * Retirer ce cinquième contrôle ne rouvre donc aucune porte d'entrée : il n'en gardait
 * aucune. Il gardait la sortie.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────
 * POURQUOI CETTE FONCTION SUBSISTE PLUTÔT QUE DE DISPARAÎTRE AVEC LE QUOTA
 * ─────────────────────────────────────────────────────────────────────────────────────
 * `checkMemberQuota` rendait DEUX choses sans rapport l'une avec l'autre : le verdict du
 * quota, et `max_active_bookings` — au motif que la ligne `nexxia_gyms` était de toute
 * façon lue. Le plafond de réservations à venir (GYM-196) est une règle VIVANTE, réglée
 * par salle, et les deux appelants s'en servent. Supprimer la fonction entière l'aurait
 * emporté avec le quota. Elle est donc réduite à ce qu'elle a toujours dû être : la
 * lecture d'une limite, sans verdict.
 *
 * ⚠️ REPLI FAIL-OPEN, ET C'EST UN CHANGEMENT ASSUMÉ. Si la lecture échoue, on rend `null`
 * — aucun plafond — et la réservation passe. Avant, une lecture en échec faisait rendre
 * `PLAN_NOT_FOUND` et REFUSAIT la réservation. Une panne de lecture passagère ne doit pas
 * fermer la salle à des membres qui ont payé : c'est la même politique que le décompte de
 * membres appliquait déjà, et c'est la décision produit du 21/09 appliquée jusqu'au bout.
 */
export async function getMaxActiveBookings(
  supabase: SupabaseClient,
  gymId: string,
): Promise<number | null> {
  const { data: gym } = await supabase
    .from('nexxia_gyms')
    .select('max_active_bookings')
    .eq('id', gymId)
    .single()

  return (gym?.max_active_bookings as number | null) ?? null
}

/**
 * GYM-63 / GYM-191 / GYM-195 / GYM-443 — abonnement qui ouvre des droits sur cette salle
 * POUR CE COURS (`slot` = time_slots.starts_at ET ends_at, OBLIGATOIRES).
 *
 * Le droit se juge au cours, pas à l'instant de la réservation (début de l'abonnement avant
 * la FIN du cours, terme après le DÉBUT du cours) : un abonnement résilié
 * ('canceling') qui finit le 21/12 ne couvre pas un cours du 23/12. 'canceling' reste ouvrant
 * jusqu'à son terme (le membre a payé). Règle : `accessFilterAt` (_shared/active-subscription.ts).
 *
 * Le booléen sert la garde 402 côté Edge. Il n'alimente plus le débit : depuis GYM-443
 * create_booking_atomic recalcule le droit sous verrou et ignore `p_has_subscription`.
 */
/**
 * GYM-252 — RENOMMÉE DEPUIS `hasActiveSubscription`.
 *
 * L'ancien nom disait « actif », un mot qui a fini par recouvrir DEUX questions : le droit
 * d'accès, et le blocage d'un nouvel achat (GYM-94). Elles divergent sur `suspended` — pas
 * de droits, mais achat bloqué — et un booléen nommé « actif » ne peut pas servir les deux.
 * Cette fonction ne répond qu'à la PREMIÈRE. Pour la seconde :
 * `findPurchaseBlockingSubscription` dans _shared/active-subscription.ts.
 */
export async function hasAccessRights(
  supabase: SupabaseClient,
  memberId: string,
  gymId: string,
  slot: AccessSlot,
): Promise<boolean> {
  // .limit(1) : deux lignes couvrantes feraient échouer maybeSingle (data null = « pas d'abonnement »).
  const { data } = await accessFilterAt(
    supabase
      .from('member_subscriptions')
      .select('id')
      .eq('member_id', memberId)
      .eq('gym_id', gymId)
      .in('status', ACCESS_SUBSCRIPTION_STATUSES),
    slot,
  )
    .limit(1)
    .maybeSingle()

  return !!data
}

/**
 * GYM-94 — disponibilité crédit, avec la MÊME sélection que la RPC : au moins une ligne
 * avec (credits_total - credits_used) > 0, via la colonne générée credits_remaining.
 *
 * ⚠️ PAS de `.limit(1)` : c'est précisément ce qui masquait des crédits cumulés et
 * provoquait un faux 402.
 */
export async function hasAvailableCredits(
  supabase: SupabaseClient,
  memberId: string,
  gymId: string,
): Promise<boolean> {
  const { count } = await supabase
    .from('member_credits')
    .select('id', { count: 'exact', head: true })
    .eq('member_id', memberId)
    .eq('gym_id', gymId)
    .gt('credits_remaining', 0)

  return (count ?? 0) > 0
}

/**
 * GYM-196 — nombre de réservations CONFIRMÉES encore à venir, pour le plafond
 * nexxia_gyms.max_active_bookings.
 *
 * Compte volontairement sur TOUTES les salles du membre, comme le fait create-booking :
 * le plafond lu est celui de la salle du créneau, mais le décompte n'est pas restreint
 * (un membre n'appartient qu'à une salle — profiles.gym_id est unique et immuable
 * depuis GYM-203).
 *
 * GYM-428 (Q1) — les réservations dont l'activité est GRATUITE ne comptent pas : un membre
 * qui a réservé le running du 26/12 ne doit pas être bloqué sur un cours payant.
 * « Gratuit » = `activityIsFree(activité, salle du créneau)`, donc le filtre de salle est
 * celui de la règle commune (activité d'une autre salle = payante). PostgREST ne sait pas
 * comparer `activities.gym_id` à `time_slots.gym_id` dans un filtre : on lit les lignes
 * (statut, date et membre filtrés comme avant) et on écarte les gratuites ici. Le volume
 * est celui des réservations à venir d'UN membre, donc petit.
 * // raccourci: lecture des lignes au lieu d'un count head (limite PostgREST de 1000 lignes,
 * // sans objet pour les réservations à venir d'un membre) — à revoir si un plafond > 1000 existe.
 */
export async function countFutureConfirmedBookings(
  supabase: SupabaseClient,
  memberId: string,
): Promise<number> {
  const { data, error } = await supabase
    .from('bookings')
    .select('id, time_slots!inner(starts_at, gym_id, activities(is_free, gym_id))')
    .eq('member_id', memberId)
    .eq('status', 'confirmed')
    .gte('time_slots.starts_at', new Date().toISOString())

  // Repli déployé conservé : lecture en échec → 0 (plafond non appliqué). Mais on le dit.
  if (error) console.error('[booking-guards] countFutureConfirmedBookings read failed', { memberId, message: error.message })

  const rows = (data ?? []) as { time_slots: unknown }[]
  return rows.filter((row) => {
    const ts = one(row.time_slots) as { gym_id?: string; activities?: unknown } | null
    return !activityIsFree(ts?.activities, ts?.gym_id)
  }).length
}

// ════════════════════════════════════════════════════════════════════════════════════════
// GYM-428 — COURS GRATUIT
// ════════════════════════════════════════════════════════════════════════════════════════
// Le caractère gratuit vient TOUJOURS du serveur : lu sur l'activité du créneau, filtré sur
// la salle du créneau. Aucun paramètre client. Une lecture manquante, une activité absente
// ou d'une autre salle = cours PAYANT (on ne lève jamais une garde sur un doute).
// Les gardes levées sont rejouées par la RPC sous verrou via `p_expect_free = true` : si
// l'activité n'est plus gratuite à ce moment, la RPC répond `not_free` sans rien écrire.

// Un embed to-one est typé en tableau par le client généré, objet unique à l'exécution.
function one(value: unknown): unknown {
  return Array.isArray(value) ? value[0] ?? null : value ?? null
}

/**
 * Règle unique du « gratuit » : `is_free === true` STRICT et activité de la salle donnée.
 * Sert à la lecture du créneau ET au décompte du plafond.
 */
export function activityIsFree(activity: unknown, gymId: string | undefined | null): boolean {
  const a = one(activity) as { is_free?: unknown; gym_id?: unknown } | null
  return a?.is_free === true && !!gymId && a.gym_id === gymId
}

/**
 * Lit le créneau puis le caractère gratuit de son activité, en deux requêtes : le filtre
 * `activities.gym_id = time_slots.gym_id` ne s'exprime pas en embed PostgREST.
 *
 * `extraColumns` : constante de l'appelant, jamais une entrée utilisateur (elle est insérée
 * telle quelle dans le select). Colonnes propres à l'appelant (`starts_at, capacity, activities(name)…`) ;
 * `id, gym_id, activity_id` sont toujours lues. Créneau introuvable → `{ slot: null,
 * isFree: false }`. Erreur de lecture de l'activité → payant.
 */
export async function readSlotForBooking(
  supabase: SupabaseClient,
  slotId: string,
  extraColumns = '',
  // deno-lint-ignore no-explicit-any
): Promise<{ slot: any | null; isFree: boolean }> {
  const columns = ['id', 'gym_id', 'activity_id', extraColumns.trim()].filter(Boolean).join(', ')
  const { data: slot, error: slotError } = await supabase
    .from('time_slots')
    .select(columns)
    .eq('id', slotId)
    .single()

  // Repli conservé : créneau illisible = introuvable (l'appelant répond 404). Mais on le dit.
  if (slotError) console.error('[booking-guards] readSlotForBooking slot read failed', { slotId, message: slotError.message })
  if (!slot) return { slot: null, isFree: false }

  // deno-lint-ignore no-explicit-any
  const { gym_id: gymId, activity_id: activityId } = slot as any
  if (!activityId || !gymId) return { slot, isFree: false }

  const { data: activity, error } = await supabase
    .from('activities')
    .select('id, gym_id, is_free')
    .eq('id', activityId)
    .eq('gym_id', gymId)
    .maybeSingle()

  if (error) console.error('[booking-guards] readSlotForBooking activity read failed (treated as paid)', { slotId, message: error.message })

  return { slot, isFree: !error && activityIsFree(activity, gymId) }
}

export interface BookingGuards {
  /** SUSPENDED (no-show) */
  suspended: boolean
  /** MAX_BOOKINGS_REACHED (plafond de réservations à venir) */
  maxBookings: boolean
  /** lecture abonnement / crédits (hasAccessRights, hasAvailableCredits) */
  accessRights: boolean
  /** PAYMENT_REQUIRED (402) */
  paymentRequired: boolean
  /** PHONE_REQUIRED (Q3 : gardée sur un cours gratuit) */
  phone: boolean
  /** ALREADY_BOOKED / ALREADY_WAITLISTED */
  duplicate: boolean
  /** à passer tel quel en `p_expect_free` : vrai dès qu'une garde est sautée */
  expectFree: boolean
}

/**
 * Quelles gardes s'appliquent. Gratuit : SUSPENDED, plafond, droits/crédits et
 * PAYMENT_REQUIRED sautés ; téléphone et doublon gardés. L'authentification et la capacité
 * ne dépendent jamais de ce helper (toujours appliquées, la capacité par la RPC).
 */
export function bookingGuardsFor(input: { isFree: boolean }): BookingGuards {
  const free = input.isFree === true
  return {
    suspended: !free,
    maxBookings: !free,
    accessRights: !free,
    paymentRequired: !free,
    phone: true,
    duplicate: true,
    expectFree: free,
  }
}

function assertExpectFreeInvariant(g: BookingGuards): void {
  const skipped = !g.suspended || !g.maxBookings || !g.accessRights || !g.paymentRequired
  if (skipped && g.expectFree !== true) {
    throw new Error('GYM-428: garde sautée sans expectFree : refus de construire les paramètres RPC')
  }
}

/**
 * Paramètres de `create_booking_atomic`. INVARIANT (audit sécurité) : toute garde sautée
 * ⇒ `p_expect_free === true` ; des gardes incohérentes lèvent une erreur. `p_allow_overbook`
 * n'est posé que par admin-book-member (qui passe `allowOverbook`).
 */
export function buildCreateBookingRpcParams(input: {
  memberId: string
  slotId: string
  gymId: string
  hasSubscription: boolean
  existingBookingId: string | null
  guards: BookingGuards
  allowOverbook?: boolean
}): Record<string, unknown> {
  assertExpectFreeInvariant(input.guards)
  const params: Record<string, unknown> = {
    p_member_id: input.memberId,
    p_slot_id: input.slotId,
    p_gym_id: input.gymId,
    // Audit : droits non lus (accessRights false) ⇒ jamais `true` ici.
    // GYM-443 : conservé pour compatibilité de signature, IGNORÉ par la RPC, qui recalcule
    // le droit à la date du créneau sous verrou. Ne jamais s'y fier pour décider d'un débit.
    p_has_subscription: input.guards.accessRights ? input.hasSubscription : false,
    p_existing_booking_id: input.existingBookingId,
    p_expect_free: input.guards.expectFree,
  }
  if (input.allowOverbook !== undefined) params.p_allow_overbook = input.allowOverbook
  return params
}

/** Paramètres de `promote_waitlist_atomic` (confirm-waitlist), même invariant. */
export function buildPromoteWaitlistRpcParams(input: {
  bookingId: string
  guards: BookingGuards
}): Record<string, unknown> {
  assertExpectFreeInvariant(input.guards)
  return { p_booking_id: input.bookingId, p_expect_free: input.guards.expectFree }
}

/** La RPC répond `{ status: 'not_free' }` sans rien écrire quand l'activité a cessé d'être gratuite. */
export function isNotFreeResult(rpcResult: unknown): boolean {
  return (rpcResult as { status?: unknown } | null | undefined)?.status === 'not_free'
}

/** Réponse commune (409). Les appelants l'habillent dans leur propre forme d'erreur. */
export const FREE_STATUS_CHANGED = {
  status: 409,
  code: 'FREE_STATUS_CHANGED',
  message: "Ce cours n'est plus gratuit. Réessaie pour voir les conditions de réservation.",
} as const

/**
 * GYM-387 (suite) — « CE CRÉNEAU EXIGE-T-IL UN TÉLÉPHONE QUE LE MEMBRE N'A PAS ? »
 *
 * L'Open Gym se pratique sans coach : la salle doit pouvoir joindre le membre pour son
 * accès. L'app 1.2.3 demande le numéro à l'ouverture, mais les versions antérieures n'ont
 * pas cet écran — seul le serveur s'applique à toutes.
 *
 * « Open Gym » = `activities.requires_coach = false` (GYM-229).
 *
 * ⚠️ `=== false`, STRICTEMENT. Un embed absent ou une colonne non lue (`undefined`, `null`)
 * ne dit pas « sans coach » : on ne refuse pas une réservation sur une lecture manquante.
 *
 * `activite` est l'embed `activities(...)` du créneau : typé en TABLEAU par le client
 * généré, objet unique à l'exécution — même contournement que `embeddedName`.
 *
 * ⚠️ Fonction PURE, appelée par create-booking seulement. admin-book-member ne l'appelle
 * pas, et c'est voulu : le gérant peut toujours inscrire un membre lui-même.
 */
export function telephoneRequisManquant(activite: unknown, phone: unknown): boolean {
  const valeur = activite as { requires_coach?: boolean | null } | { requires_coach?: boolean | null }[] | null
  const une = Array.isArray(valeur) ? valeur[0] ?? null : valeur
  if (une?.requires_coach !== false) return false
  return typeof phone !== 'string' || phone.trim() === ''
}
