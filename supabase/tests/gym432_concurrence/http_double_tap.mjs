// GYM-432 tâche 6 : double appui HTTP RÉEL sur cancel-booking (STAGING UNIQUEMENT). Lancé par http_run.sh (garde-fous, nettoyage, vérification finale).
// Aucune dépendance : fetch de Node. Identifiants lus par `node --env-file` (jamais affichés). Non déterministe : 10 passes.
// Chaque passe : remise à zéro (clean.sql + fixtures.sql, qui posent B1 confirmée et la DÉBITENT pour de vrai par debit_credit_fifo,
// avec contrôle que le débit tombe sur le lot de fixture), relevé de credits_used, deux POST cancel-booking en parallèle, relevé.
// Sortie : 0 = 10 vertes, 1 = au moins une rouge, 2 = erreur de lanceur ou de garde-fou, 4 = fixtures non posées.
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const STAGING_REF = 'buovgpokubrkejunmauq'
const R2 = 'c1000000-0000-0000-0000-000000000003'
const B1 = 'd4320000-0000-00c0-0002-000000000001'
const PASSES = 10
const { WD, DIR, GYM432_TMP } = process.env
const fail = (m, c = 2) => { console.error(m); process.exit(c) }
if (!WD || !DIR || !GYM432_TMP) fail('WD, DIR et GYM432_TMP attendus (lancer http_run.sh)')
if (readFileSync(join(WD, 'supabase/.temp/project-ref'), 'utf8') !== STAGING_REF) fail('workdir hors staging')
const BASE = `https://${STAGING_REF}.supabase.co`
const ANON = process.env.STAGING_ANON_KEY
const EMAIL = process.env.STAGING_MEMBER_CLONE_EMAIL
const PASSWORD = process.env.STAGING_MEMBER_CLONE_PASSWORD
if (!ANON || !EMAIL || !PASSWORD) fail('STAGING_ANON_KEY / STAGING_MEMBER_CLONE_EMAIL / STAGING_MEMBER_CLONE_PASSWORD manquants dans .env.test')

function sql(file) {
  const out = execFileSync('supabase', ['db', 'query', '--workdir', WD, '--linked', '--agent=no', '-o', 'json', '-f', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const a = out.indexOf('['), b = out.lastIndexOf(']')
  if (a < 0) throw new Error('sortie SQL illisible')
  return JSON.parse(out.slice(a, b + 1))[0]
}
const dos = join(GYM432_TMP, 'http'); mkdirSync(dos, { recursive: true })
writeFileSync(join(dos, 'reset.sql'), readFileSync(join(DIR, 'clean.sql'), 'utf8') + '\n' + readFileSync(join(DIR, 'fixtures.sql'), 'utf8'))
const etat = () => sql(join(DIR, 'check.sql')).releve.etat

// Connexion r2, vérifiée par comparaison d'identifiant (booléen affiché seulement).
const tok = await fetch(`${BASE}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) })
const tokJson = await tok.json().catch(() => ({}))
if (!tok.ok || !tokJson.access_token) fail(`connexion refusée (HTTP ${tok.status})`)
const jwt = tokJson.access_token
const me = await (await fetch(`${BASE}/auth/v1/user`, { headers: { apikey: ANON, Authorization: `Bearer ${jwt}` } })).json().catch(() => ({}))
const estR2 = me.id === R2
console.log(`compte connecté = r2 : ${estR2}`)
if (!estR2) fail('le compte connecté n\'est pas r2 : arrêt')

const call = async () => {
  const r = await fetch(`${BASE}/functions/v1/cancel-booking`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ booking_id: B1 }) })
  const j = await r.json().catch(() => ({}))
  return { s: r.status, c: j.code ?? j.status ?? (r.status === 200 ? 'ok' : '?') }
}

const lignes = []
for (let p = 1; p <= PASSES; p++) {
  try { const out = execFileSync('supabase', ['db', 'query', '--workdir', WD, '--linked', '--agent=no', '-o', 'json', '-f', join(dos, 'reset.sql')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); if (!out.includes('fixtures posees')) throw new Error('pas de « fixtures posees »') }
  catch (e) { fail(`passe ${p} : fixtures non posées : ${String(e.message).split('\n')[0]}`, 4) }
  const avant = etat()
  if (avant.b1_status !== 'confirmed' || avant.b1_lien !== true || avant.b1_rembourse !== false) fail(`passe ${p} : B1 mal posée ${JSON.stringify(avant)}`, 4)
  const [x, y] = await Promise.all([call(), call()])
  const apres = etat()
  const rep = [x, y].sort((a, b) => a.s - b.s)
  const delta = apres.lot_used - avant.lot_used
  const ok = rep[0].s === 200 && rep[1].s === 400 && rep[1].c === 'ALREADY_CANCELLED' && delta === -1
  lignes.push({ p, ok })
  console.log(`passe ${String(p).padStart(2)} | ${rep.map((r) => `${r.s} ${r.c}`).join(' + ').padEnd(34)} | credits_used ${avant.lot_used} -> ${apres.lot_used} (delta ${delta}) | B1 ${apres.b1_ligne.status}, lien ${apres.b1_ligne.lien}, rembourse ${apres.b1_ligne.rembourse}, tardive ${apres.b1_ligne.is_late_cancel} | ${ok ? 'VERT' : 'ROUGE'}`)
}
const v = lignes.filter((l) => l.ok).length
console.log(`TOTAL : ${v}/${PASSES} vertes, ${PASSES - v} rouges`)
process.exit(v === PASSES ? 0 : 1)
