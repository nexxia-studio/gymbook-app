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

const APRES_CUTOFF = '2026-12-01T10:00:00Z'
const AVANT_CUTOFF = '2026-06-01T10:00:00Z'

interface Scenario {
  isFree: boolean
  debited?: string | null
  bookedAt?: string
  abonnement?: boolean
  wasWaitlisted?: boolean
  isLate?: boolean
  isSlotPassed?: boolean
  legacy?: { id: string; credits_used: number } | null
}

async function lancer(s: Scenario) {
  const appels: string[] = []
  const erreurs: unknown[][] = []
  const booking: CancelBookingRow = {
    id: 'b1', member_id: 'm1', gym_id: 'g1',
    debited_credit_id: s.debited === undefined ? null : s.debited,
    booked_at: s.bookedAt ?? APRES_CUTOFF,
  }
  const deps: RefundDeps = {
    hasActiveSubscription: () => { appels.push('sub'); return Promise.resolve(s.abonnement ?? false) },
    readCredit: (id) => { appels.push(`readCredit:${id}`); return Promise.resolve({ id, credits_used: 2 }) },
    setCreditUsed: (id, n) => { appels.push(`setUsed:${id}:${n}`); return Promise.resolve() },
    clearDebitedCredit: () => { appels.push('clear'); return Promise.resolve() },
    findLegacyCredit: () => { appels.push('legacy'); return Promise.resolve(s.legacy === undefined ? { id: 'c9', credits_used: 3 } : s.legacy) },
  }
  const original = console.error
  console.error = (...a: unknown[]) => { erreurs.push(a) }
  try {
    await runCreditRefund({
      booking, isFree: s.isFree,
      wasWaitlisted: s.wasWaitlisted ?? false,
      isLateCancellation: s.isLate ?? false,
      isSlotPassed: s.isSlotPassed ?? false,
    }, deps)
  } finally {
    console.error = original
  }
  return { appels, erreurs }
}

Deno.test('gratuit sans crédit tracé, annulé tard : aucune lecture ni écriture', async () => {
  const { appels } = await lancer({ isFree: true, isLate: true })
  eq(appels, [])
})

Deno.test('gratuit sans crédit tracé, annulé tôt : aucune lecture ni écriture', async () => {
  const { appels, erreurs } = await lancer({ isFree: true })
  eq(appels, [])
  eq(erreurs.length, 0)
})

Deno.test('gratuit avec debited_credit_id, annulé tôt : remboursement ciblé (cours payant passé en gratuit)', async () => {
  const { appels, erreurs } = await lancer({ isFree: true, debited: 'c1' })
  eq(appels, ['sub', 'readCredit:c1', 'setUsed:c1:1', 'clear'])
  eq(erreurs.length, 0, 'plus de journal anomalie')
})

Deno.test('gratuit avec debited_credit_id, annulé tard : pas de remboursement, comme un cours payant', async () => {
  const { appels } = await lancer({ isFree: true, debited: 'c1', isLate: true })
  eq(appels, ['sub'])
})

Deno.test("gratuit avec debited_credit_id, en liste d'attente : pas de remboursement, comme un cours payant", async () => {
  const { appels } = await lancer({ isFree: true, debited: 'c1', wasWaitlisted: true })
  eq(appels, ['sub'])
})

Deno.test('gratuit avec debited_credit_id, abonnement actif : pas de remboursement, comme un cours payant', async () => {
  const { appels } = await lancer({ isFree: true, debited: 'c1', abonnement: true })
  eq(appels, ['sub'])
})

Deno.test('gratuit avec debited_credit_id, créneau passé : pas de remboursement, comme un cours payant', async () => {
  const { appels } = await lancer({ isFree: true, debited: 'c1', isSlotPassed: true })
  eq(appels, ['sub'])
})

Deno.test('gratuit avec booked_at antérieur au cutoff : pas de repli LIFO', async () => {
  const { appels } = await lancer({ isFree: true, bookedAt: AVANT_CUTOFF })
  eq(appels, [])
})

Deno.test('payant en liste d\'attente : seule la lecture d\'abonnement, aucune écriture', async () => {
  const { appels } = await lancer({ isFree: false, debited: 'c1', wasWaitlisted: true })
  eq(appels, ['sub'])
})

Deno.test('payant sur créneau passé : seule la lecture d\'abonnement, aucune écriture', async () => {
  const { appels } = await lancer({ isFree: false, debited: 'c1', isSlotPassed: true })
  eq(appels, ['sub'])
})

Deno.test('payant legacy sans ligne de crédit à rembourser : aucune écriture', async () => {
  const { appels } = await lancer({ isFree: false, bookedAt: AVANT_CUTOFF, legacy: null })
  eq(appels, ['sub', 'legacy'])
})

Deno.test('payant annulé tôt avec crédit débité : remboursement ciblé comme avant', async () => {
  const { appels, erreurs } = await lancer({ isFree: false, debited: 'c1' })
  eq(appels, ['sub', 'readCredit:c1', 'setUsed:c1:1', 'clear'])
  eq(erreurs.length, 0)
})

Deno.test('payant legacy (avant cutoff, sans traçage) : repli LIFO comme avant', async () => {
  const { appels } = await lancer({ isFree: false, bookedAt: AVANT_CUTOFF })
  eq(appels, ['sub', 'legacy', 'setUsed:c9:2'])
})

Deno.test('payant post-cutoff sans traçage : aucun remboursement (abonnement)', async () => {
  const { appels } = await lancer({ isFree: false })
  eq(appels, ['sub'])
})

Deno.test('payant annulé tard : pas de remboursement, comme avant', async () => {
  const { appels } = await lancer({ isFree: false, debited: 'c1', isLate: true })
  eq(appels, ['sub'])
})

Deno.test('payant sous abonnement actif : pas de remboursement', async () => {
  const { appels } = await lancer({ isFree: false, debited: 'c1', abonnement: true })
  eq(appels, ['sub'])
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
