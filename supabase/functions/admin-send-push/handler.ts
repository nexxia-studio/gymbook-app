// GYM-408 — LE CŒUR DE `admin-send-push`, DÉPENDANCES INJECTÉES.
//
// `index.ts` appelle `Deno.serve()` au chargement et n'est pas importable par un banc.
// L'ENCHAÎNEMENT vit donc ici, testé par `handler_test.ts` avec des doublures. Même modèle
// que `admin-stop-subscription/handler.ts`.
//
// 🔴 L'APPARTENANCE EST LA SEULE BARRIÈRE. `notify` écrit en service_role une ligne pour un
// membre désigné par le CLIENT : il n'est appelé qu'après l'identité (JWT), le rôle et
// `member_gyms`. La salle de la ligne est celle de l'APPELANT, jamais une valeur du corps.
import type { IssueNotification, Notification } from '../_shared/notify.ts'

export interface SendPushDeps {
  /** L'utilisateur du JWT, ou null. */
  getUser(): Promise<{ id: string } | null>
  /** Le profil de l'appelant (lu en service_role), ou null. */
  readCaller(userId: string): Promise<{ role: string | null; gym_id: string | null } | null>
  /** Le membre appartient-il à cette salle (`member_gyms`) ? */
  isMember(memberId: string, gymId: string): Promise<boolean>
  /** `notifier` : la ligne de la boîte, puis le push. */
  notify(n: Notification): Promise<IssueNotification>
}

export interface SendPushResult {
  status: number
  body: Record<string, unknown>
}

const ROLES_ADMIN = ['gym_admin', 'super_admin']
const refus = (status: number, code: string): SendPushResult => ({ status, body: { error: true, code } })
const texte = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
/** Bornes de la ligne écrite dans la boîte (le dashboard envoie le nom de la salle et le
 *  texte saisi par le gérant, borné à 1000 dans sa modale) : un corps de plusieurs Mo
 *  serait refusé par Expo mais ÉCRIT quand même. */
export const TITLE_MAX = 150
export const BODY_MAX = 1000

export async function sendPushWith(corps: unknown, deps: SendPushDeps): Promise<SendPushResult> {
  // ── 0. LE CORPS ──────────────────────────────────────────────────────────────
  // Le titre et le corps partent tels quels dans une ligne de la boîte : chaînes non vides
  // exigées (un objet ou un nombre passait l'ancien simple test de vérité).
  if (typeof corps !== 'object' || corps === null || Array.isArray(corps)) return refus(400, 'BAD_REQUEST')
  const { member_id: memberId, title, body } = corps as Record<string, unknown>
  if (!texte(memberId) || !texte(title) || !texte(body)) return refus(400, 'BAD_REQUEST')
  if (title.length > TITLE_MAX || body.length > BODY_MAX) return refus(400, 'BAD_REQUEST')

  // ── 1. QUI APPELLE ? L'identité vient du jeton, jamais du corps. ─────────────────
  const user = await deps.getUser()
  if (!user) return refus(401, 'UNAUTHENTICATED')

  // ── 2. EST-IL GÉRANT, ET DE QUELLE SALLE ? ───────────────────────────────────
  const caller = await deps.readCaller(user.id)
  if (!caller || !caller.role || !ROLES_ADMIN.includes(caller.role)) return refus(403, 'FORBIDDEN')
  if (!caller.gym_id) return refus(403, 'NO_GYM')

  // ── 3. LE MEMBRE VISÉ EST-IL DE SA SALLE ? (`member_gyms`, pas `profiles.gym_id`) ─
  if (!(await deps.isMember(memberId, caller.gym_id))) return refus(403, 'MEMBER_NOT_IN_GYM')

  // ── 4. LA LIGNE DE LA BOÎTE, PUIS LE PUSH ──────────────────────────────────────
  // La boîte de réception est la vérité : la ligne 'communication' s'écrit toujours, avec
  // ou sans jeton, et le push est un bonus dont le sort est rendu au gérant (`push_refus`,
  // un CODE, jamais le jeton). ⚠️ `pushType` 'admin_message' : la valeur que les binaires
  // en circulation reçoivent déjà ; l'app 1.2.4 ouvre Messages au toucher (GYM-407).
  // ⚠️ Plus de `NO_PUSH_TOKEN` : un dashboard antérieur reçoit `ok: true` et affiche
  // « envoyé », ce qui est vrai (le message est dans l'app). Ordre de déploiement libre.
  const issue = await deps.notify({
    gymId: caller.gym_id,
    memberId,
    type: 'communication',
    title,
    body,
    pushType: 'admin_message',
  })
  // ⚠️ `notifier` pousse AVANT d'écrire : le push a pu partir même si la ligne a échoué.
  if (!issue.inbox_written) return refus(500, 'INBOX_WRITE_FAILED')
  return { status: 200, body: { ok: true, push_sent: issue.push_sent, push_refus: issue.push_refus } }
}
