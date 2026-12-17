// GYM-408 — message du gérant à un membre : ce que dit le dashboard, sans navigateur.
//
//     npm --prefix apps/dashboard run test:admin-push
//
// Script à corps de module, comme `stop-subscription.test.ts`. Les textes sont lus dans les
// VRAIS fr.json / en.json : une clé manquante ou un tiret long fait échouer ce banc.
import i18next, { type TFunction } from 'i18next'
import fr from '../locales/fr.json'
import en from '../locales/en.json'
import { edgeErrorMessage } from '../lib/edgeErrors'
import { ADMIN_PUSH_BODY_MAX, PUSH_OUTCOMES, pushMessageBody, pushOutcome, pushOutcomeKey, pushOutcomeToastVariant, shouldLogPush } from '../lib/adminPush'

let failures = 0
function check(label: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${label}`)
  else { failures++; console.log(`  ✗ ${label}${detail ? ` (${detail})` : ''}`) }
}
function eq(label: string, got: unknown, want: unknown): void {
  check(label, got === want, `reçu ${JSON.stringify(got)}, attendu ${JSON.stringify(want)}`)
}
async function translator(lng: 'fr' | 'en'): Promise<TFunction> {
  const instance = i18next.createInstance()
  await instance.init({
    lng, fallbackLng: false,
    resources: { fr: { translation: fr }, en: { translation: en } },
    interpolation: { escapeValue: false },
  })
  return instance.t
}
const tFr = await translator('fr')
const tEn = await translator('en')
console.warn = () => {}

console.log('\nCAS 1 : le sort du push, lu dans la réponse de admin-send-push')
eq('push parti', pushOutcome({ ok: true, push_sent: true, push_refus: null }), 'sent')
eq('membre sans jeton', pushOutcome({ ok: true, push_sent: false, push_refus: 'no_token' }), 'no_token')
eq('offre sans notifications', pushOutcome({ ok: true, push_sent: false, push_refus: 'notifications_disabled' }), 'plan_off')
eq('ticket Expo refusé', pushOutcome({ ok: true, push_sent: false, push_refus: 'DeviceNotRegistered' }), 'push_failed')
eq('résolution du plan en panne', pushOutcome({ ok: true, push_sent: false, push_refus: 'PLAN_RESOLUTION_FAILED' }), 'push_failed')
eq('refus absent mais push non parti', pushOutcome({ ok: true, push_sent: false }), 'push_failed')
eq('push_sent non booléen', pushOutcome({ ok: true, push_sent: 'yes', push_refus: null }), 'push_failed')
// Fonction antérieure à GYM-408 : `{ ok: true }` seul n'était rendu qu'après un push accepté.
eq('fonction antérieure : { ok: true } seul', pushOutcome({ ok: true }), 'sent')
// GYM-410 : doublon refusé par le serveur dans les 30 s, affiché comme un succès.
eq('doublon récent → déjà envoyé', pushOutcome({ ok: true, code: 'ALREADY_SENT_RECENTLY' }), 'already_sent')
eq('doublon récent prime sur un push_sent', pushOutcome({ ok: true, code: 'ALREADY_SENT_RECENTLY', push_sent: true }), 'already_sent')

console.log('\nCAS 2 : les textes, en français et en anglais')
const attenduFr: Record<string, string> = {
  sent: 'Message envoyé.',
  no_token: "Message envoyé dans l'app. Ce membre n'a pas activé les notifications : il le verra à sa prochaine ouverture.",
  plan_off: "Message envoyé dans l'app. Ton offre n'inclut pas les notifications sur téléphone.",
  push_failed: "Message envoyé dans l'app. La notification n'a pas pu partir.",
  already_sent: 'Message déjà envoyé.',
}
for (const o of PUSH_OUTCOMES) {
  eq(`fr : ${o}`, tFr(pushOutcomeKey(o)), attenduFr[o])
  const enTxt = tEn(pushOutcomeKey(o))
  check(`en : ${o} traduit`, typeof enTxt === 'string' && enTxt !== pushOutcomeKey(o) && enTxt !== attenduFr[o], enTxt)
  check(`aucun tiret long : ${o}`, !/[—–]/.test(tFr(pushOutcomeKey(o)) + enTxt))
}

console.log('\nCAS 3 : l’échec d’écriture de la boîte reste une erreur, avec son texte')
const msgFr = edgeErrorMessage('INBOX_WRITE_FAILED', tFr, { name: 'Léa' })
check('INBOX_WRITE_FAILED connu en fr', msgFr !== tFr('edge_errors.FALLBACK') && !/[—–]/.test(msgFr), msgFr)
const msgEn = edgeErrorMessage('INBOX_WRITE_FAILED', tEn, { name: 'Léa' })
check('INBOX_WRITE_FAILED connu en en', msgEn !== tEn('edge_errors.FALLBACK') && !/[—–]/.test(msgEn), msgEn)

console.log('\nCAS 4 : le texte saisi dans la modale')
eq('limite alignée sur le serveur', ADMIN_PUSH_BODY_MAX, 1000)
eq('vide → rien à envoyer', pushMessageBody(''), null)
eq('espaces seuls → rien à envoyer', pushMessageBody('   \n\t '), null)
eq('espaces de bordure rognés', pushMessageBody('  Salle fermée lundi.\n '), 'Salle fermée lundi.')
eq('espaces internes gardés', pushMessageBody('Ligne 1\n\nLigne 2'), 'Ligne 1\n\nLigne 2')
eq('1000 caractères utiles → accepté', pushMessageBody('a'.repeat(1000))?.length, 1000)
eq('1000 caractères entourés d’espaces → accepté', pushMessageBody(`  ${'a'.repeat(1000)}  `)?.length, 1000)
eq('1001 caractères utiles → refusé', pushMessageBody('a'.repeat(1001)), null)

console.log('\nCAS 4 bis : GYM-410, un doublon refusé ne se journalise pas')
eq('déjà envoyé → pas de ligne au journal', shouldLogPush('already_sent'), false)
for (const o of PUSH_OUTCOMES.filter((x) => x !== 'already_sent')) eq(`${o} → journalisé`, shouldLogPush(o), true)

console.log('\nCAS 4 ter : GYM-410, « déjà envoyé » ne se confond pas avec « envoyé »')
eq('déjà envoyé → toast avertissement', pushOutcomeToastVariant('already_sent'), 'warning')
for (const o of PUSH_OUTCOMES.filter((x) => x !== 'already_sent')) eq(`${o} → toast succès`, pushOutcomeToastVariant(o), 'success')

console.log('\nCAS 5 : les textes de la modale')
const CLES_MODALE = ['title', 'label', 'hint', 'send', 'sending', 'cancel']
for (const [lng, tr] of [['fr', tFr], ['en', tEn]] as const) {
  for (const k of CLES_MODALE) {
    const v = tr(`members.push_modal.${k}`, { name: 'Léa' })
    check(`${lng} : members.push_modal.${k} présent`, v !== `members.push_modal.${k}` && v.trim() !== '', v)
    check(`${lng} : members.push_modal.${k} sans tiret long`, !/[—–]/.test(v), v)
  }
  check(`${lng} : titre au prénom`, tr('members.push_modal.title', { name: 'Léa' }).includes('Léa'))
  check(`${lng} : members.push_default_message supprimée`, tr('members.push_default_message') === 'members.push_default_message')
}
eq('fr : titre', tFr('members.push_modal.title', { name: 'Léa' }), 'Message à Léa')
eq('fr : ligne sous la zone', tFr('members.push_modal.hint'), "Il le retrouvera dans l'écran Messages de l'app, même sans notifications.")
check('fr : tutoiement dans la modale', !CLES_MODALE.some((k) => /(^|[^\p{L}])(vous|votre|vos)(?![\p{L}])/iu.test(tFr(`members.push_modal.${k}`, { name: 'Léa' }))))

console.log(failures === 0 ? '\n✅ admin-push : tout passe' : `\n❌ admin-push : ${failures} échec(s)`)
process.exit(failures === 0 ? 0 : 1)
