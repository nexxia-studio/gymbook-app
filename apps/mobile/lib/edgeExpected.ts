// Classement des refus métier des Edge Functions (GYM-270). Module léger, sans Supabase ni
// Sentry, pour rester importable dans un test sous tsx.

/**
 * REFUS MÉTIER CONNUS — relevés dans supabase/functions/, pas inventés.
 *
 * ⚠️ CE QUI N'Y FIGURE PAS EST DÉLIBÉRÉ :
 *   · les échecs d'infrastructure (BOOKING_FAILED, DB_INSERT_FAILED, MOLLIE_ERROR,
 *     CONFIG_ERROR, INTERNAL_ERROR, PLAN_RESOLUTION_FAILED…) : ce sont des pannes, elles
 *     doivent alerter ;
 *   · les MISSING_* (paramètre absent) : le serveur les rend en 400, mais c'est L'APP qui
 *     a mal appelé. Un bug d'appel doit se voir, pas se taire.
 *
 * Ajouter un code ici, c'est décider qu'on ne veut plus en être averti. À faire seulement
 * quand le produit sait l'afficher au membre.
 */
export const EXPECTED_EDGE_CODES: ReadonlySet<string> = new Set([
  // ── Réservation / liste d'attente ──
  'SUSPENDED', 'PAYMENT_REQUIRED', 'NO_CREDIT', 'MAX_BOOKINGS_REACHED',
  'BOOKING_LIMIT_REACHED', 'ALREADY_BOOKED', 'ALREADY_WAITLISTED', 'ALREADY_CANCELLED',
  'BOOKING_NOT_FOUND', 'NOT_WAITLISTED', 'WAITLIST_EXPIRED',
  'SLOT_NOT_FOUND', 'SLOT_CANCELLED', 'SLOT_PAST', 'SLOT_FULL', 'FULL',
  'PHONE_REQUIRED',
  // GYM-435 — l'app sait les afficher (bloc free_course) : le cours vient de changer de
  // statut, ou la place vient d'être confirmée. Refus normaux, en 409.
  // PROFILE_UNAVAILABLE (503) est ABSENT exprès : un 503 est une panne, elle reste dans
  // Sentry (décision validée le 17/12). Le message est affiché, l'alerte part quand même.
  'FREE_STATUS_CHANGED', 'BOOKING_STATE_CHANGED',
  // ── Formules, paiements, abonnements ──
  'SUBSCRIPTION_ACTIVE', 'SUBSCRIPTION_ALREADY_ACTIVE', 'SUBSCRIPTION_PAST_DUE',
  'SUBSCRIPTION_ENGAGED',
  'PLAN_NOT_FOUND', 'PLAN_MISCONFIGURED', 'PLAN_ALREADY_USED',
  'PLAN_NOT_ONE_TIME', 'PLAN_NOT_RECURRING',
  'PLAN_PAYMENTS_DISABLED', 'PLAN_MEMBER_LIMIT', 'PLAN_ADMIN_LIMIT',
  // ── Facture ──
  'NOT_PAID', 'NO_EMAIL', 'NOT_FOUND',
  // ── Accès ──
  'UNAUTHORIZED', 'FORBIDDEN', 'WRONG_GYM', 'GYM_FORBIDDEN', 'MEMBER_MISMATCH',
  'PROFILE_NOT_FOUND',
])

/** La règle du ticket GYM-270 : 4xx + code connu = attendu. Le test de statut vient EN
 *  PREMIER : un 5xx portant par hasard un code connu reste une panne. */
export function isExpectedEdgeFailure(status: number, code: string): boolean {
  return status >= 400 && status < 500 && EXPECTED_EDGE_CODES.has(code)
}
