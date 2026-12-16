// GYM-408 — BANC DU CŒUR DE `admin-send-push`.
//
//     deno test --no-check supabase/functions/admin-send-push/handler_test.ts
//
// AUCUN RÉSEAU, AUCUNE BASE : chaque dépendance est une doublure qui note ses appels. Ce banc
// tient le CONTRAT de la réponse et l'ORDRE : `notifier` écrit en service_role pour un membre
// désigné par le client, il ne doit JAMAIS être appelé avant que l'appartenance soit prouvée.
import type { IssueNotification, Notification } from '../_shared/notify.ts'
import { sendPushWith, type SendPushDeps } from './handler.ts'

function eq(actual: unknown, expected: unknown, message = ''): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${message}\n  attendu : ${e}\n  obtenu  : ${a}`)
}

const GYM = 'gym-1'
const MEMBRE = '22222222-2222-4222-8222-222222222222'
const CORPS = { member_id: MEMBRE, title: 'Dopamine', body: 'Salle fermée lundi.' }
const ISSUE_OK: IssueNotification = { inbox_written: true, push_sent: true, push_attempted: true, push_refus: null }

function monde(o: {
  user?: { id: string } | null
  caller?: { role: string | null; gym_id: string | null } | null
  membre?: boolean
  issue?: IssueNotification
  /** null = un message identique est parti il y a moins de 30 s (GYM-410). */
  claim?: string | null
} = {}) {
  const appels: string[] = []
  const notifs: Notification[] = []
  const deps: SendPushDeps = {
    getUser() { appels.push('getUser'); return Promise.resolve(o.user === undefined ? { id: 'admin-1' } : o.user) },
    readCaller(id) { appels.push(`readCaller:${id}`); return Promise.resolve(o.caller === undefined ? { role: 'gym_admin', gym_id: GYM } : o.caller) },
    isMember(memberId, gymId) { appels.push(`isMember:${memberId}:${gymId}`); return Promise.resolve(o.membre ?? true) },
    claim(senderId, gymId, memberId, body) {
      appels.push(`claim:${senderId}:${gymId}:${memberId}:${body}`)
      return Promise.resolve(o.claim === undefined ? 'claim-1' : o.claim)
    },
    release(claimId) { appels.push(`release:${claimId}`); return Promise.resolve() },
    notify(n) { appels.push('notify'); notifs.push(n); return Promise.resolve(o.issue ?? ISSUE_OK) },
  }
  return { deps, appels, notifs }
}

Deno.test('push accepté → 200 { ok, push_sent: true, push_refus: null }', async () => {
  const m = monde()
  const r = await sendPushWith(CORPS, m.deps)
  eq(r, { status: 200, body: { ok: true, push_sent: true, push_refus: null } })
})

Deno.test('ligne écrite sans jeton → 200 ok, push_refus no_token, plus de NO_PUSH_TOKEN', async () => {
  const m = monde({ issue: { inbox_written: true, push_sent: false, push_attempted: false, push_refus: 'no_token' } })
  const r = await sendPushWith(CORPS, m.deps)
  eq(r, { status: 200, body: { ok: true, push_sent: false, push_refus: 'no_token' } })
})

Deno.test('offre sans notifications → 200 ok, push_refus notifications_disabled', async () => {
  const m = monde({ issue: { inbox_written: true, push_sent: false, push_attempted: true, push_refus: 'notifications_disabled' } })
  const r = await sendPushWith(CORPS, m.deps)
  eq(r, { status: 200, body: { ok: true, push_sent: false, push_refus: 'notifications_disabled' } })
})

Deno.test('ligne non écrite → 500 INBOX_WRITE_FAILED, même si le push est parti', async () => {
  const m = monde({ issue: { inbox_written: false, push_sent: true, push_attempted: true, push_refus: null } })
  const r = await sendPushWith(CORPS, m.deps)
  eq(r, { status: 500, body: { error: true, code: 'INBOX_WRITE_FAILED' } })
})

Deno.test('notifier reçoit la salle de l’APPELANT, le type communication et le push admin_message', async () => {
  const m = monde()
  await sendPushWith({ ...CORPS, gym_id: 'autre-salle', type: 'waitlist_promoted', pushType: 'x' }, m.deps)
  eq(m.notifs, [{ gymId: GYM, memberId: MEMBRE, type: 'communication', title: 'Dopamine', body: 'Salle fermée lundi.', pushType: 'admin_message' }])
})

Deno.test('ordre : identité, rôle, appartenance, revendication, PUIS notifier', async () => {
  const m = monde()
  await sendPushWith(CORPS, m.deps)
  eq(m.appels, ['getUser', 'readCaller:admin-1', `isMember:${MEMBRE}:${GYM}`, `claim:admin-1:${GYM}:${MEMBRE}:${CORPS.body}`, 'notify'])
})

Deno.test('membre hors de la salle → 403 MEMBER_NOT_IN_GYM, AUCUN appel à notifier', async () => {
  const m = monde({ membre: false })
  const r = await sendPushWith(CORPS, m.deps)
  eq(r, { status: 403, body: { error: true, code: 'MEMBER_NOT_IN_GYM' } })
  eq(m.appels.includes('notify'), false, 'notifier appelé')
})

Deno.test('non authentifié → 401, rien d’autre', async () => {
  const m = monde({ user: null })
  const r = await sendPushWith(CORPS, m.deps)
  eq(r, { status: 401, body: { error: true, code: 'UNAUTHENTICATED' } })
  eq(m.appels, ['getUser'])
})

Deno.test('rôle membre, rôle nul, profil absent → 403 FORBIDDEN, aucun appel à notifier', async () => {
  for (const caller of [{ role: 'member', gym_id: GYM }, { role: null, gym_id: GYM }, null]) {
    const m = monde({ caller })
    const r = await sendPushWith(CORPS, m.deps)
    eq(r, { status: 403, body: { error: true, code: 'FORBIDDEN' } }, JSON.stringify(caller))
    eq(m.appels.includes('notify') || m.appels.some((a) => a.startsWith('isMember')), false)
  }
})

Deno.test('gérant sans salle → 403 NO_GYM, aucun appel à notifier', async () => {
  const m = monde({ caller: { role: 'gym_admin', gym_id: null } })
  const r = await sendPushWith(CORPS, m.deps)
  eq(r, { status: 403, body: { error: true, code: 'NO_GYM' } })
  eq(m.appels.includes('notify'), false)
})

Deno.test('super_admin accepté', async () => {
  const m = monde({ caller: { role: 'super_admin', gym_id: GYM } })
  eq((await sendPushWith(CORPS, m.deps)).status, 200)
})

Deno.test('corps invalide → 400 BAD_REQUEST, aucune dépendance appelée', async () => {
  const invalides: unknown[] = [
    null, 'texte', [], {},
    { ...CORPS, member_id: undefined }, { ...CORPS, member_id: '' }, { ...CORPS, member_id: 42 },
    { ...CORPS, title: undefined }, { ...CORPS, title: '   ' }, { ...CORPS, title: { a: 1 } },
    { ...CORPS, body: undefined }, { ...CORPS, body: '' }, { ...CORPS, body: ['x'] },
  ]
  for (const corps of invalides) {
    const m = monde()
    const r = await sendPushWith(corps, m.deps)
    eq(r, { status: 400, body: { error: true, code: 'BAD_REQUEST' } }, JSON.stringify(corps))
    eq(m.appels, [], JSON.stringify(corps))
  }
})

Deno.test('longueurs : titre ≤ 150, corps ≤ 1000, au-delà 400 sans aucun appel', async () => {
  const limite = monde()
  eq((await sendPushWith({ ...CORPS, title: 't'.repeat(150), body: 'b'.repeat(1000) }, limite.deps)).status, 200)
  for (const corps of [{ ...CORPS, title: 't'.repeat(151) }, { ...CORPS, body: 'b'.repeat(1001) }, { ...CORPS, body: 'b'.repeat(5_000_000) }]) {
    const m = monde()
    eq(await sendPushWith(corps, m.deps), { status: 400, body: { error: true, code: 'BAD_REQUEST' } })
    eq(m.appels, [])
  }
})

Deno.test('panne de lecture (profil ou member_gyms) → l’appel échoue, AUCUN appel à notifier', async () => {
  for (const panne of ['readCaller', 'isMember'] as const) {
    const m = monde()
    const echec = () => { m.appels.push(`${panne}:panne`); return Promise.reject(new Error('base injoignable')) }
    if (panne === 'readCaller') m.deps.readCaller = echec
    else m.deps.isMember = echec
    let leve = false
    try { await sendPushWith(CORPS, m.deps) } catch { leve = true }
    eq(leve, true, `${panne} : l'appel aurait dû échouer`)
    eq(m.appels.includes('notify'), false, `${panne} : notifier appelé`)
  }
})

// ── GYM-410 : un double clic ne doit pas écrire deux lignes ni pousser deux fois ──────────

Deno.test('GYM-410 : message identique dans les 30 s → 200 ok + ALREADY_SENT_RECENTLY, AUCUN appel à notifier', async () => {
  const m = monde({ claim: null })
  const r = await sendPushWith(CORPS, m.deps)
  eq(r, { status: 200, body: { ok: true, code: 'ALREADY_SENT_RECENTLY' } })
  eq(m.appels.includes('notify'), false, 'notifier appelé')
  eq(m.appels.some((a) => a.startsWith('release')), false, 'revendication libérée à tort')
})

Deno.test('GYM-410 : la revendication porte le gérant du JWT et la salle de l’appelant, jamais le corps', async () => {
  const m = monde()
  await sendPushWith({ ...CORPS, sender_id: 'pirate', gym_id: 'autre-salle' }, m.deps)
  eq(m.appels.filter((a) => a.startsWith('claim')), [`claim:admin-1:${GYM}:${MEMBRE}:${CORPS.body}`])
})

Deno.test('GYM-410 : la clé porte le corps rogné (un espace final ne contourne pas la fenêtre)', async () => {
  const m = monde()
  await sendPushWith({ ...CORPS, body: `  ${CORPS.body} \n` }, m.deps)
  eq(m.appels.filter((a) => a.startsWith('claim')), [`claim:admin-1:${GYM}:${MEMBRE}:${CORPS.body}`])
})

Deno.test('GYM-410 : aucune revendication avant l’appartenance prouvée', async () => {
  for (const o of [{ user: null }, { caller: { role: 'member', gym_id: GYM } }, { membre: false }]) {
    const m = monde(o)
    await sendPushWith(CORPS, m.deps)
    eq(m.appels.some((a) => a.startsWith('claim')), false, JSON.stringify(o))
  }
})

Deno.test('GYM-410 : ligne non écrite → la revendication est libérée (un renvoi reste possible)', async () => {
  const m = monde({ issue: { inbox_written: false, push_sent: false, push_attempted: true, push_refus: null } })
  const r = await sendPushWith(CORPS, m.deps)
  eq(r.status, 500)
  eq(m.appels.slice(-2), ['notify', 'release:claim-1'])
})

Deno.test('GYM-410 : notifier lève → revendication libérée, puis l’erreur remonte', async () => {
  const m = monde()
  m.deps.notify = () => { m.appels.push('notify'); return Promise.reject(new Error('panne')) }
  let leve = false
  try { await sendPushWith(CORPS, m.deps) } catch { leve = true }
  eq(leve, true)
  eq(m.appels.slice(-2), ['notify', 'release:claim-1'])
})

Deno.test('GYM-410 : une libération en panne ne masque pas la réponse', async () => {
  const m = monde({ issue: { inbox_written: false, push_sent: false, push_attempted: true, push_refus: null } })
  m.deps.release = () => Promise.reject(new Error('base injoignable'))
  eq(await sendPushWith(CORPS, m.deps), { status: 500, body: { error: true, code: 'INBOX_WRITE_FAILED' } })
})

Deno.test('GYM-410 : succès → la revendication est gardée (c’est elle qui bloque le second clic)', async () => {
  const m = monde()
  eq((await sendPushWith(CORPS, m.deps)).status, 200)
  eq(m.appels.some((a) => a.startsWith('release')), false)
})

Deno.test('GYM-410 : panne de la revendication → l’appel échoue, AUCUN appel à notifier', async () => {
  const m = monde()
  m.deps.claim = () => Promise.reject(new Error('rpc'))
  let leve = false
  try { await sendPushWith(CORPS, m.deps) } catch { leve = true }
  eq(leve, true)
  eq(m.appels.includes('notify'), false)
})
