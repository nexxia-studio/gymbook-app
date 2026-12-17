// GYM-219 — Traduction des refus serveur en messages ACTIONNABLES.
//
// VÉCU EN QA (Antoine, 05/08) : ajout d'un membre à un cours depuis /planning, le membre
// n'avait plus de crédit. Le toast a dit « impossible d'ajouter ce membre » SANS EN
// DONNER LA RAISON. Il a fallu tester un SECOND membre pour comprendre.
// Au comptoir, le gérant a quelqu'un devant lui : il ne sait pas s'il doit vendre une
// carte, libérer une place, ou si la personne est déjà inscrite. Il tâtonne devant son
// client.
//
// ⚠️ LE DIAGNOSTIC EXISTAIT DÉJÀ. Les Edge Functions renvoient des codes précis
// (NO_CREDIT, FULL, ALREADY_BOOKED…). C'est l'interface qui les écrasait en un message
// unique. Ce module ne crée aucune information : il cesse d'en jeter.
//
// FORME REPRISE DE GYM-204 (admin-lift-suspension), qui distinguait déjà NOT_SUSPENDED de
// WRONG_GYM avec des messages dédiés et dont le client TESTAIT le retour d'erreur.
//
// ⚠️ TABLE UNIQUE, VOLONTAIREMENT. Elle vivra plus longtemps que les écrans qui
// l'utilisent : un objet recopié dans chaque modale divergerait au premier ajout de code.
import type { TFunction } from 'i18next'

/**
 * Détails que certaines Edge Functions joignent au refus, en plus du `code`.
 *
 * Ce ne sont pas des décorations : chacun rend le message ACTIONNABLE là où le code seul
 * resterait vague. « Limite atteinte » n'aide pas, « limite de 3 réservations » si.
 */
export interface EdgeErrorBody {
  code?: string
  /** MAX_BOOKINGS_REACHED — plafond de la salle (nexxia_gyms.max_active_bookings). */
  limit?: number
  /** SUSPENDED — échéance de la sanction, pour la nommer avant de proposer sa levée. */
  suspended_until?: string
  /** FULL — position que le membre OCCUPERAIT en liste d'attente s'il l'accepte. */
  waitlist_position?: number
  /** BADGE_CODE_TAKEN (GYM-224) — prénom du membre qui porte DÉJÀ ce code. */
  holder_first_name?: string | null
  // ── GYM-246/247 — plafonds de plan Viniz. Le serveur JOINT son propre décompte au
  // refus : c'est lui qui a dit non, c'est son compte qui fait foi. « 15 / 15 » se lit,
  // « limite atteinte » non — et un toast générique est le défaut que GYM-219 a corrigé.
  /** PLAN_MEMBER_LIMIT / PLAN_ADMIN_LIMIT — nombre actuellement consommé. */
  current?: number
  /** PLAN_MEMBER_LIMIT / PLAN_ADMIN_LIMIT — plafond du plan. */
  max?: number
  // ── GYM-231 — ce qui transforme un refus FULL en DEUX issues ouvertes. ──
  /** FULL — l'activité autorise-t-elle le dépassement (activities.max_overbook > 0) ? */
  overbook_allowed?: boolean
  /** FULL — la marge paramétrée, pour la nommer plutôt que de dire « c'est possible ». */
  overbook_margin?: number
  /** FULL — combien de membres attendent déjà. Le point d'équité, avant de forcer. */
  waitlist_count?: number
}

/**
 * Lit le corps JSON d'un refus d'Edge Function.
 *
 * supabase-js emballe une réponse HTTP en erreur dans une FunctionsHttpError dont le corps
 * original n'est accessible que via `error.context` (une Response non consommée). Sans ça,
 * on ne dispose que d'un « Edge Function returned a non-2xx status code » inexploitable
 * pour afficher un message précis à l'utilisateur.
 *
 * ⚠️ UNE Response NE SE LIT QU'UNE FOIS. C'est pourquoi tout passe par cette fonction :
 * un second appel sur la même erreur trouverait le flux déjà consommé et renverrait un
 * corps vide. Les appelants qui ont besoin du code ET d'un détail (`limit`,
 * `suspended_until`…) doivent donc lire le corps UNE seule fois, ici.
 */
export async function extractErrorBody(error: unknown): Promise<EdgeErrorBody> {
  const ctx = (error as { context?: Response } | null)?.context
  if (ctx && typeof ctx.json === 'function') {
    try {
      return (await ctx.json()) as EdgeErrorBody
    } catch {
      /* corps non-JSON */
    }
  }
  return {}
}

/** Raccourci du cas courant : seul le code métier intéresse l'appelant. */
export async function extractErrorCode(error: unknown): Promise<string | undefined> {
  return (await extractErrorBody(error)).code
}

/**
 * Erreur porteuse du code métier, pour les hooks qui signalent un échec en LEVANT plutôt
 * qu'en renvoyant un résultat.
 *
 * Ces hooks jetaient l'erreur brute de supabase-js : l'appelant ne récupérait qu'un
 * « Edge Function returned a non-2xx status code » et affichait un message générique. Le
 * `catch` peut désormais lire `err.code` — et `edgeErrorCodeOf` s'en charge sans que
 * l'appelant ait à connaître cette classe.
 */
export class EdgeError extends Error {
  readonly code?: string
  constructor(code?: string) {
    super(code ?? 'EDGE_ERROR')
    this.name = 'EdgeError'
    this.code = code
  }
}

/** Code métier d'une exception attrapée, ou `undefined` (panne réseau, erreur hors protocole). */
export function edgeErrorCodeOf(err: unknown): string | undefined {
  return err instanceof EdgeError ? err.code : undefined
}

/**
 * Codes CONNUS, relevés en lisant les Edge Functions appelées par le dashboard — jamais
 * devinés. Chacun a une entrée `edge_errors.<CODE>` en fr ET en en.
 *
 * Un code absent de cette liste retombe sur le repli honnête (cf. `resolveEdgeError`) :
 * c'est volontaire, un message inventé serait pire qu'un message vague.
 */
export const KNOWN_EDGE_ERROR_CODES = [
  // ── mark-attendance (pointage + walk-in comptoir, GYM-174) ──
  'FULL', 'NO_CREDIT', 'ALREADY_BOOKED', 'SLOT_CANCELLED', 'SLOT_TOO_OLD',
  'BOOKING_NOT_FOUND', 'SLOT_NOT_FOUND', 'INVALID_STATUS', 'INVALID_SOURCE_STATUS',
  'BOOKING_FAILED', 'MARK_FAILED',
  // ── create-booking (côté membre) ET admin-book-member (GYM-226, inscription à un
  //    cours FUTUR par le gérant). Ces trois codes n'étaient PLUS « non atteignables
  //    depuis le dashboard » dès GYM-226 : le gérant les rencontre désormais tous les
  //    trois, et ce sont trois gestes différents — attendre, lever la suspension
  //    (admin-lift-suspension), vendre une formule (admin-sell-plan). ──
  'MAX_BOOKINGS_REACHED', 'SUSPENDED', 'PAYMENT_REQUIRED',
  // ── admin-book-member (GYM-226), codes propres à ce chemin ──
  //  · ALREADY_WAITLISTED — distinct d'ALREADY_BOOKED : le membre a une place PROMISE,
  //    pas une place ACQUISE. Les confondre ferait dire au gérant « c'est bon, tu es
  //    inscrit » à quelqu'un qui ne l'est pas.
  //  · SLOT_PAST — le geste demandé n'est pas celui-ci : sur un cours déjà tenu, c'est le
  //    pointage walk-in qui sert.
  //  · MEMBER_QUOTA_REACHED — quota de membres du plan Viniz (limite d'abonnement de la
  //    salle, pas du membre) : rien à faire au comptoir, c'est un sujet de facturation.
  //    🔴 21/09 — PLUS AUCUNE FONCTION NE LE PRODUIT : le quota de membres ne borne plus
  //    la réservation (ni côté membre, ni côté gérant). L'entrée RESTE listée à dessein,
  //    et pas par oubli : tant que la production sert l'ancienne version d'
  //    `admin-book-member`, le code peut encore arriver, et le retirer maintenant le
  //    ferait retomber sur le message de repli — un refus clair redeviendrait vague
  //    pendant la fenêtre de déploiement. À retirer une fois les deux fonctions
  //    déployées ; le message de la salle pleine, lui, reste servi par
  //    `admin-create-member` sous PLAN_MEMBER_LIMIT.
  'ALREADY_WAITLISTED', 'SLOT_PAST', 'MEMBER_QUOTA_REACHED',
  // ── GYM-428 : mark-attendance et admin-book-member (409). L'activité a cessé d'être
  //    gratuite entre l'affichage et le geste ; rien n'a été écrit. ──
  'FREE_STATUS_CHANGED',
  // ── admin-book-member (GYM-231, dépassement de capacité) ──
  //  · OVERBOOK_REASON_REQUIRED — le serveur refuse un dépassement sans motif. Normalement
  //    inatteignable depuis la modale (le bouton reste inerte tant que le champ est vide) ;
  //    il reste listé parce qu'un refus muet serait pire qu'un refus redondant, et parce
  //    que le contrôle qui compte est celui du serveur, pas celui de l'écran.
  'OVERBOOK_REASON_REQUIRED',
  // ── create-refund (GYM-209 / GYM-189) ──
  'MOLLIE_SCOPE_MISSING', 'MOLLIE_TOKEN_EXPIRED', 'MOLLIE_ERROR', 'INSUFFICIENT_BALANCE',
  'SUBSCRIPTION_PAYMENT', 'MANUAL_PAYMENT', 'NOT_REFUNDABLE', 'NOTHING_TO_REFUND',
  'AMOUNT_TOO_HIGH', 'INVALID_AMOUNT', 'PAYMENT_NOT_FOUND',
  // ── adjust-credits (GYM-182) ──
  'INVALID_DELTA', 'REASON_REQUIRED', 'MEMBER_NOT_IN_GYM', 'ADJUST_FAILED',
  // ── GYM-246 — gardes serveur de plan Viniz ──
  //  · PLAN_MEMBER_LIMIT / PLAN_ADMIN_LIMIT sont interceptés AVANT le mapping par une
  //    modale d'upsell (PlanLimitModal) : ils portent des chiffres qu'un toast perdrait.
  //    Ils restent listés ici pour le cas où un appelant non encore migré les rencontre.
  //  · PLAN_RESOLUTION_FAILED est une PANNE, pas un refus de droit : son message ne doit
  //    jamais parler de plan, sinon une coupure passagère se lit comme une rétrogradation.
  'PLAN_MEMBER_LIMIT', 'PLAN_ADMIN_LIMIT', 'PLAN_PAYMENTS_DISABLED', 'PLAN_RESOLUTION_FAILED',
  // ── admin-create-member ──
  'EMAIL_EXISTS', 'INVALID_EMAIL', 'PLAN_NOT_FOUND', 'PLAN_MISCONFIGURED',
  'PLAN_NOT_ONE_TIME', 'INVALID_PAYMENT_METHOD', 'CREATE_FAILED', 'MISSING_FIELDS',
  // ── admin-sell-plan (GYM-222 — vente au comptoir à un membre existant) ──
  // Partage les gardes de formule ci-dessus (module _shared/counter-sale.ts) et y ajoute :
  //  · SUBSCRIPTION_ACTIVE — refus LÉGITIME : un abonnement en cours ouvre déjà l'accès
  //    illimité. À EXPLIQUER, jamais à masquer : le gérant doit comprendre qu'il ne s'agit
  //    pas d'une panne mais d'un achat qui ne servirait à rien au membre.
  //  · PAYMENT_NOT_RECORDED / CREDITS_NOT_APPLIED — l'argent a été annoncé mais la trace ou
  //    la contrepartie manque. Le gérant doit le savoir TOUT DE SUITE, pas le découvrir
  //    quand le membre voudra réserver.
  //  · SUBSCRIPTION_PAST_DUE (GYM-252) — refus LÉGITIME, et DISTINCT du précédent : le
  //    membre a un abonnement dont le prélèvement a échoué (past_due) ou qui est suspendu
  //    pour impayé. Ouvrir un second abonnement le laisserait avec DEUX mandats SEPA dès
  //    que Mollie régularise le premier — il retente jusqu'à 5 fois. Les deux refus
  //    demandent au gérant des gestes opposés : ne rien faire, ou faire régulariser. Les
  //    confondre sous un seul code lui ferait répéter la vente.
  'SUBSCRIPTION_ACTIVE', 'SUBSCRIPTION_PAST_DUE', 'PAYMENT_NOT_RECORDED', 'CREDITS_NOT_APPLIED',
  'MISSING_MEMBER_ID', 'MISSING_PLAN_ID',
  // PLAN_ALREADY_USED n'est PAS renvoyé par le comptoir (dérogation gérant GYM-193, cf.
  // _shared/counter-sale.ts) — seulement par create-payment, côté app membre. Il est mappé
  // ici parce que le code est partagé avec le libre-service et qu'un refus non traduit
  // retomberait sur « l'action n'a pas abouti ».
  'PLAN_ALREADY_USED',
  // ── admin-update-member ──
  //  · BADGE_CODE_TAKEN (GYM-224) — refus LÉGITIME, à EXPLIQUER : le code est déjà porté
  //    par quelqu'un d'autre dans la salle. L'erreur brute de l'index unique (« duplicate
  //    key value violates unique constraint … ») n'apprend au gérant ni QUE le code est
  //    pris, ni PAR QUI — or c'est tout ce qu'il a besoin de savoir, badge en main. Le
  //    serveur renvoie donc le prénom du porteur, que le message nomme.
  'INVALID_FIRST_NAME', 'INVALID_LAST_NAME', 'INVALID_PHONE', 'NO_FIELDS', 'UPDATE_FAILED',
  'INVALID_BADGE_CODE', 'BADGE_CODE_TAKEN',
  // ── admin-lift-suspension (GYM-204, le modèle) ──
  'NOT_SUSPENDED', 'REASON_TOO_LONG',
  // ── admin-stop-subscription (GYM-190, arrêt d'un abonnement par le gérant) ──
  //  · NOT_STOPPABLE / NOT_RECURRING / PAYMENT_IN_FLIGHT / END_DATE_UNKNOWN — refus
  //    LÉGITIMES rendus dès l'aperçu : la fiche les affiche sans ouvrir le formulaire.
  //  · MOLLIE_NOT_CONNECTED / MOLLIE_STOP_FAILED — Mollie n'a rien arrêté, donc rien n'a
  //    changé en base : le message doit le dire, le gérant peut réessayer.
  //  · MOLLIE_READ_FAILED — Mollie n'a pas pu être CONSULTÉ (paiements, statut) : possible
  //    dès l'aperçu, rien n'a été modifié.
  //  · STOP_NOT_PERSISTED — l'inverse : Mollie A arrêté, la base n'a pas suivi. Réessayer
  //    est le bon geste (Mollie répond « déjà annulé », la fonction poursuit).
  'MISSING_SUBSCRIPTION_ID', 'NOT_STOPPABLE', 'NOT_RECURRING', 'END_DATE_UNKNOWN',
  'PAYMENT_IN_FLIGHT', 'RENEWAL_NOT_RECORDED', 'MOLLIE_NOT_CONNECTED', 'MOLLIE_READ_FAILED', 'MOLLIE_STOP_FAILED',
  'STOP_NOT_PERSISTED',
  // ── invite-team-member / team-access ──
  'ALREADY_ACTIVE', 'INVALID_ROLE', 'LINK_FAILED', 'LAST_ADMIN', 'CANNOT_REVOKE_SELF',
  'NOT_TEAM_MEMBER', 'REVOKE_FAILED', 'LIST_FAILED',
  // ── cancel-slot (GYM-143) ──
  'SLOT_STARTED', 'CANCEL_FAILED',
  // ── generate-invoice ──
  'NOT_PAID', 'NO_EMAIL', 'RESEND_NOT_CONFIGURED', 'EMAIL_SEND_FAILED', 'GYM_NOT_FOUND',
  // ── send-communication ──
  'ALREADY_SENT',
  // ── HÉRITÉ : rendu par admin-send-push AVANT GYM-408 (membre sans jeton). Depuis GYM-408,
  //    la ligne s'écrit quand même et la réponse est `ok: true` avec `push_refus: 'no_token'`.
  //    Gardé tant qu'une fonction antérieure peut être déployée. ──
  'NO_PUSH_TOKEN',
  // ── admin-send-push (GYM-408) : la ligne de la boîte n'a pas pu s'écrire. ⚠️ Le push a pu
  //    partir (notifier pousse AVANT d'écrire) : le texte le dit, un renvoi le doublerait. ──
  'INBOX_WRITE_FAILED',
  // ── transverses (toutes fonctions) ──
  //
  // GYM-227 — UNAUTHORIZED figurait déjà ici, mais RIEN NE LE PRODUISAIT côté client.
  // Ce module traite les refus MÉTIER : des décisions rendues par une fonction qui a bien
  // reconnu son appelant. Un 401 est l'inverse — la fonction n'a jamais eu lieu, et
  // personne ne regardait le statut HTTP. Le 12/08, l'expiration s'est donc affichée en
  // « Erreur lors de la connexion Mollie » : un diagnostic métier pour une panne d'auth.
  // C'est désormais lib/edgeInvoke.ts qui émet ce code, après avoir tenté un
  // renouvellement et UN rejeu, et après avoir clos la session morte.
  'FORBIDDEN', 'UNAUTHORIZED', 'WRONG_GYM', 'MEMBER_NOT_FOUND', 'MEMBER_DELETED',
  'NOT_A_MEMBER', 'NO_GYM', 'NOT_FOUND', 'SERVER_ERROR',
] as const

export type EdgeErrorCode = (typeof KNOWN_EDGE_ERROR_CODES)[number]

const KNOWN = new Set<string>(KNOWN_EDGE_ERROR_CODES)

/** Éléments de contexte que l'écran connaît et que le message peut nommer. */
export interface EdgeErrorContext {
  /** Prénom (ou nom complet) du membre concerné — le gérant a souvent plusieurs
   *  personnes devant lui, « ce membre » ne suffit pas à savoir laquelle. */
  name?: string | null
  /** Plafond renvoyé par le serveur, pour MAX_BOOKINGS_REACHED. */
  limit?: number | null
  /**
   * GYM-224 — porteur ACTUEL d'un code de badge déjà pris (BADGE_CODE_TAKEN).
   *
   * ⚠️ Distinct de `name`, qui désigne le membre que l'action VISAIT. Ici les deux
   * personnes sont différentes, et c'est justement l'information utile : « ce code est
   * déjà attribué à Julie » dit au gérant chez qui aller vérifier.
   */
  holder?: string | null
}

/**
 * Message affichable pour un refus serveur.
 *
 * ⚠️ REPLI HONNÊTE — un code inconnu (fonction déployée plus récemment que ce build,
 * code ajouté côté serveur) donne « l'action a échoué », SANS inventer de cause. Un
 * message faux est pire qu'un message vague : il enverrait le gérant vendre une carte à
 * quelqu'un dont le problème est ailleurs. Le code technique part en console pour le
 * diagnostic, jamais à l'écran.
 */
export function edgeErrorMessage(
  code: string | undefined,
  t: TFunction,
  ctx: EdgeErrorContext = {},
): string {
  if (!code || !KNOWN.has(code)) {
    if (code) console.warn('[edgeErrors] code inconnu de ce build :', code)
    return t('edge_errors.FALLBACK')
  }
  // Un membre sans nom connu reste désigné de façon grammaticale, jamais par une chaîne
  // vide qui produirait «  n'a plus de crédit ».
  const name = ctx.name?.trim() || t('edge_errors.default_member')
  // GYM-224 — un porteur inconnu (course rare sur l'index unique, cf. admin-update-member)
  // retombe sur « un autre membre » : le refus reste vrai, seul le nom manque.
  const holder = ctx.holder?.trim() || t('edge_errors.default_other_member')
  return t(`edge_errors.${code}`, { name, holder, limit: ctx.limit ?? undefined })
}

/**
 * Raccourci du cas courant : une erreur supabase-js → un message affichable.
 * Enchaîne l'extraction du code et sa traduction.
 */
export async function resolveEdgeError(
  error: unknown,
  t: TFunction,
  ctx: EdgeErrorContext = {},
): Promise<string> {
  return edgeErrorMessage(await extractErrorCode(error), t, ctx)
}
