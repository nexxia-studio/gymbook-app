// GYM-428 — BANC DE LA DÉCISION D'ANNULATION de `cancel-booking` (remboursement + pénalité).
//
//     deno test --no-check supabase/functions/cancel-booking/logic_test.ts
//
// Lectures et écritures injectées : aucun réseau. `index.ts` appelle `Deno.serve()` au
// chargement et n'est pas importable.
import { type CancelBookingRow, decideWaitlistLeave, ownershipError, runCreditRefund, type RefundDeps, shouldApplyPenalty } from './logic.ts'

function eq(actual: unknown, expected: unknown, msg = ''): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${msg}\n  attendu : ${e}\n  obtenu  : ${a}`)
}

interface Scenario {
  isFree: boolean
  debited?: string | null
  wasWaitlisted?: boolean
  isLate?: boolean
  isSlotPassed?: boolean
}

async function lancer(s: Scenario) {
  const appels: string[] = []
  const booking: CancelBookingRow = {
    id: 'b1', member_id: 'm1', gym_id: 'g1',
    debited_credit_id: s.debited === undefined ? null : s.debited,
  }
  const deps: RefundDeps = {
    readCredit: (id) => { appels.push(`readCredit:${id}`); return Promise.resolve({ id, credits_used: 2 }) },
    setCreditUsed: (id, n) => { appels.push(`setUsed:${id}:${n}`); return Promise.resolve() },
    clearDebitedCredit: () => { appels.push('clear'); return Promise.resolve() },
  }
  await runCreditRefund({
    booking, isFree: s.isFree,
    wasWaitlisted: s.wasWaitlisted ?? false,
    isLateCancellation: s.isLate ?? false,
    isSlotPassed: s.isSlotPassed ?? false,
  }, deps)
  return { appels }
}

// GYM-443 — règle unique : crédit rendu SI ET SEULEMENT SI debited_credit_id est renseigné et
// l'annulation éligible. Aucune lecture d'abonnement, aucun repli legacy.
const REMBOURSE = ['readCredit:c1', 'setUsed:c1:1', 'clear']

Deno.test('GYM-443 (a) payant, debited_credit_id renseigné, dans les délais : crédit rendu et lien effacé', async () => {
  const { appels } = await lancer({ isFree: false, debited: 'c1' })
  eq(appels, REMBOURSE)
})

Deno.test('GYM-443 (b) debited_credit_id NULL (payant) : aucun remboursement, aucune lecture de crédit', async () => {
  const { appels } = await lancer({ isFree: false })
  eq(appels, [])
})

Deno.test('GYM-443 (c) debited_credit_id renseigné mais annulation tardive : aucun remboursement', async () => {
  eq((await lancer({ isFree: false, debited: 'c1', isLate: true })).appels, [])
})

Deno.test('GYM-443 (c) debited_credit_id renseigné mais liste d\'attente : aucun remboursement', async () => {
  eq((await lancer({ isFree: false, debited: 'c1', wasWaitlisted: true })).appels, [])
})

Deno.test('GYM-443 (c) debited_credit_id renseigné mais créneau passé : aucun remboursement', async () => {
  eq((await lancer({ isFree: false, debited: 'c1', isSlotPassed: true })).appels, [])
})

Deno.test('GYM-443 (d) cours gratuit avec debited_credit_id : remboursement ciblé inchangé', async () => {
  eq((await lancer({ isFree: true, debited: 'c1' })).appels, REMBOURSE)
})

Deno.test('GYM-443 cours gratuit sans debited_credit_id : aucune lecture ni écriture', async () => {
  eq((await lancer({ isFree: true })).appels, [])
  eq((await lancer({ isFree: true, isLate: true })).appels, [])
})

Deno.test('GYM-443 cours gratuit avec debited_credit_id, tardif / attente / passé : aucun remboursement', async () => {
  eq((await lancer({ isFree: true, debited: 'c1', isLate: true })).appels, [])
  eq((await lancer({ isFree: true, debited: 'c1', wasWaitlisted: true })).appels, [])
  eq((await lancer({ isFree: true, debited: 'c1', isSlotPassed: true })).appels, [])
})

Deno.test('GYM-443 (e) ancienne réservation sans debited_credit_id : plus de repli LIFO, aucun remboursement', async () => {
  // Le repli legacy (findLegacyCredit, cutoff GYM-70b) n'existe plus : RefundDeps n'a aucune
  // lecture « dernier crédit utilisé ». Prod relue le 20/12 : 0 réservation à venir antérieure au cutoff.
  const { appels } = await lancer({ isFree: false })
  eq(appels, [])
})

Deno.test('GYM-443 idempotence : crédit introuvable, le lien est quand même effacé, aucune écriture de crédit', async () => {
  const appels: string[] = []
  await runCreditRefund(
    { booking: { id: 'b1', member_id: 'm1', gym_id: 'g1', debited_credit_id: 'c1' }, isFree: false, wasWaitlisted: false, isLateCancellation: false, isSlotPassed: false },
    {
      readCredit: () => Promise.resolve(null),
      setCreditUsed: (id) => { appels.push(`setUsed:${id}`); return Promise.resolve() },
      clearDebitedCredit: () => { appels.push('clear'); return Promise.resolve() },
    },
  )
  eq(appels, ['clear'])
})

Deno.test('pénalité : gratuit tardif sauté, payant tardif appliqué, hors tardif jamais', () => {
  const base = { isLateCancellation: true, isSlotPassed: false, hasProfile: true }
  eq(shouldApplyPenalty({ ...base, isFree: true }), false)
  eq(shouldApplyPenalty({ ...base, isFree: false }), true)
  eq(shouldApplyPenalty({ ...base, isFree: false, isLateCancellation: false }), false)
  eq(shouldApplyPenalty({ ...base, isFree: false, isSlotPassed: true }), false)
  eq(shouldApplyPenalty({ ...base, isFree: false, hasProfile: false }), false)
})

Deno.test("réservation d'un autre membre : refus 403 inchangé, avant toute lecture de gratuité", () => {
  const b = { id: 'b1', member_id: 'm2', status: 'confirmed' }
  eq(ownershipError(b, 'm1'), { status: 403, code: 'FORBIDDEN', message: 'Accès refusé' })
  eq(ownershipError(null, 'm1'), { status: 404, code: 'BOOKING_NOT_FOUND', message: 'Réservation introuvable' })
  eq(ownershipError({ ...b, member_id: 'm1' }, 'm1'), null)
})

// ── GYM-428 : sortie de liste d'attente gardée par status = 'waitlisted' ──
Deno.test("sortie de liste d'attente : 1 ligne touchée, chemin nominal inchangé", () => {
  eq(decideWaitlistLeave({ updatedRows: 1, error: null }), { kind: 'left' })
})

Deno.test("sortie de liste d'attente : 0 ligne (promue entre-temps), 409 et aucune annulation silencieuse", () => {
  const r = decideWaitlistLeave({ updatedRows: 0, error: null })
  eq(r.kind, 'respond')
  if (r.kind === 'respond') {
    eq(r.status, 409)
    eq(r.code, 'BOOKING_STATE_CHANGED')
  }
})

Deno.test("sortie de liste d'attente : erreur SQL, 500 UPDATE_FAILED comme avant", () => {
  const r = decideWaitlistLeave({ updatedRows: 0, error: { message: 'boom' } })
  eq(r, { kind: 'respond', status: 500, code: 'UPDATE_FAILED', message: 'boom' })
})
