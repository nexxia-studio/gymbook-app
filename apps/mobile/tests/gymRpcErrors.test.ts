// GYM-409 — « ce refus vient-il du confinement gérant ? »
//
//     cd apps/mobile && npx tsx tests/gymRpcErrors.test.ts
//
// ⚠️ SCRIPT À CORPS DE MODULE, comme les autres tests de ce dossier.
import { GYM_ADMIN_GYM_LOCKED, isGymAdminLocked } from '../lib/gymRpcErrors'

let failures = 0
function check(label: string, cond: boolean): void {
  if (cond) console.log(`  ✓ ${label}`)
  else { failures++; console.log(`  ✗ ${label}`) }
}

console.log('isGymAdminLocked')
check('reconnaît le refus gérant de switch_active_gym (PT403 + HINT)',
  isGymAdminLocked({ code: 'PT403', hint: GYM_ADMIN_GYM_LOCKED, message: 'switch_active_gym: un gérant ne peut pas changer de salle' }))
check('reconnaît le refus gérant du PATCH profiles (42501 + HINT)',
  isGymAdminLocked({ code: '42501', hint: GYM_ADMIN_GYM_LOCKED }))
check('ne confond pas « pas membre » (PT403 sans ce HINT)',
  !isGymAdminLocked({ code: 'PT403', hint: 'GYM_NOT_A_MEMBER' }))
check('ne confond pas « email non confirmé » (PT403 sans ce HINT)',
  !isGymAdminLocked({ code: 'PT403', hint: 'GYM_EMAIL_NOT_CONFIRMED' }))
check('ne se fie pas au message seul', !isGymAdminLocked({ code: 'PT403', message: GYM_ADMIN_GYM_LOCKED }))
check('pas d’erreur → faux', !isGymAdminLocked(null) && !isGymAdminLocked(undefined))

if (failures > 0) { console.log(`\n${failures} échec(s)`); process.exit(1) }
console.log('\nTout est vert.')
