// GYM-432 tâche 6, avenant GYM-448 (tâche 7) : double appui HTTP RÉEL sur cancel-booking (STAGING UNIQUEMENT). Lancé par http_run.sh (garde-fous, nettoyage, vérification finale).
// Aucune dépendance : fetch de Node. Identifiants lus par `node --env-file` (jamais affichés). Non déterministe : 10 passes.
// Chaque passe : remise à zéro (clean.sql + fixtures.sql, qui posent B1 confirmée et la DÉBITENT pour de vrai par debit_credit_fifo,
// avec contrôle que le débit tombe sur le lot de fixture), relevé de credits_used, deux POST cancel-booking en parallèle, relevé.
// Attendu depuis GYM-448 : deux 200, dont exactement un avec already_cancelled: true, et un seul crédit rendu (delta -1).
// Sortie : 0 = toutes vertes, 1 = au moins une passe rouge (JAMAIS une erreur technique), 2 = erreur de lanceur, de garde-fou ou exception, 3 = sortie illisible, 4 = fixtures non posées.
// Option : --passes N (10 par défaut ; 10 reste la valeur exigée pour le verdict final).
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const STAGING_REF = 'buovgpokubrkejunmauq'
const R2 = 'c1000000-0000-0000-0000-000000000003'
const B1 = 'd4320000-0000-00c0-0002-000000000001'
const fail = (m, c = 2) => { console.error(m); process.exit(c) }
let PASSES = 10
const ia = process.argv.indexOf('--passes')
if (ia >= 0) { PASSES = Number(process.argv[ia + 1]); if (!Number.isInteger(PASSES) || PASSES < 1) fail('--passes attend un entier >= 1') }
if (process.env.SUPABASE_PROJECT_ID && process.env.SUPABASE_PROJECT_ID !== STAGING_REF) fail('SUPABASE_PROJECT_ID pointe sur un autre projet que le staging : arrêt.')
const { WD, DIR, GYM432_TMP } = process.env
if (!WD || !DIR || !GYM432_TMP) fail('WD, DIR et GYM432_TMP attendus (lancer http_run.sh)')
// Environnement des appels à la CLI : liste blanche (PATH, HOME, USER, TMPDIR, LANG, SUPABASE_ACCESS_TOKEN), rien d'autre.
const CLI_ENV = Object.fromEntries(['PATH', 'HOME', 'USER', 'TMPDIR', 'LANG', 'SUPABASE_ACCESS_TOKEN'].filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]))
class Illisible extends Error {}
const cli = (file) => execFileSync('supabase', ['db', 'query', '--workdir', WD, '--linked', '--agent=no', '-o', 'json', '-f', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: CLI_ENV })
function sql(file) {
  const out = cli(file)
  const a = out.indexOf('['), b = out.lastIndexOf(']')
  if (a < 0 || b < a) throw new Illisible('sortie SQL illisible')
  try { return JSON.parse(out.slice(a, b + 1))[0] } catch { throw new Illisible('sortie SQL illisible') }
}
const T = () => ({ signal: AbortSignal.timeout(30000) })
const sobre = (e) => String(e?.message ?? e).replace(/Bearer\s+\S+/g, 'Bearer ***').replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '***').replace(/sb_(publishable|secret)_\w+/g, '***').replace(/sbp_\w+/g, '***').split('\n')[0]

let jwt = null, ANON_K = null
const logout = async () => {
  if (!jwt) return
  try { await fetch(`https://${STAGING_REF}.supabase.co/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: ANON_K, Authorization: `Bearer ${jwt}` }, ...T() }) } catch { /* meilleur effort */ }
  jwt = null
}
try {
  if (readFileSync(join(WD, 'supabase/.temp/project-ref'), 'utf8') !== STAGING_REF) fail('workdir hors staging')
  const BASE = `https://${STAGING_REF}.supabase.co`
  const ANON = process.env.STAGING_ANON_KEY
  const EMAIL = process.env.STAGING_MEMBER2_CLONE_EMAIL
  const PASSWORD = process.env.STAGING_MEMBER2_CLONE_PASSWORD
  if (!ANON || !EMAIL || !PASSWORD) fail('STAGING_ANON_KEY / STAGING_MEMBER2_CLONE_EMAIL / STAGING_MEMBER2_CLONE_PASSWORD manquants dans .env.test')
  const dos = join(GYM432_TMP, 'http'); mkdirSync(dos, { recursive: true })
  writeFileSync(join(dos, 'reset.sql'), readFileSync(join(DIR, 'clean.sql'), 'utf8') + '\n' + readFileSync(join(DIR, 'fixtures.sql'), 'utf8'))
  const etat = () => sql(join(DIR, 'check.sql')).releve.etat

  // Connexion r2, vérifiée par comparaison d'identifiant (booléen affiché seulement).
  const tok = await fetch(`${BASE}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }), ...T() })
  const tokJson = await tok.json().catch(() => ({}))
  if (!tok.ok || !tokJson.access_token) fail(`connexion refusée (HTTP ${tok.status})`)
  jwt = tokJson.access_token; ANON_K = ANON
  const me = await (await fetch(`${BASE}/auth/v1/user`, { headers: { apikey: ANON, Authorization: `Bearer ${jwt}` }, ...T() })).json().catch(() => ({}))
  const estR2 = me.id === R2
  console.log(`compte connecté = r2 : ${estR2}`)
  if (!estR2) { await logout(); fail('le compte connecté n\'est pas r2 : arrêt') }

  const call = async () => {
    const r = await fetch(`${BASE}/functions/v1/cancel-booking`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ booking_id: B1 }), ...T() })
    const j = await r.json().catch(() => ({}))
    const already = r.status === 200 && j.already_cancelled === true
    return { s: r.status, c: j.code ?? j.status ?? (r.status === 200 ? (already ? 'already_cancelled' : 'ok') : '?'), noshow: j.noshow ?? null, cancelled: j.cancelled === true, already }
  }

  const h0 = etat().late_cancel_hours
  console.log(`late_cancel_hours (salle Clone, défaut 2 si absent ou NULL) : ${h0}`)
  if (!Number.isFinite(Number(h0)) || Number(h0) >= 72) { await logout(); fail(`late_cancel_hours = ${h0} >= 72 : le créneau à +3 j deviendrait une annulation tardive, arrêt`, 4) }
  const lignes = []
  for (let p = 1; p <= PASSES; p++) {
    let sortie
    try { sortie = cli(join(dos, 'reset.sql')) } catch (e) {
      const txt = `${e.stdout ?? ''}\n${e.stderr ?? ''}\n${e.message ?? ''}`
      const l = txt.split('\n').find((x) => x.includes('FIXTURE:')) ?? String(e.message).split('\n')[0]
      fail(`passe ${p} : fixtures non posées : ${sobre(l)}`, 4)
    }
    if (!sortie.includes('fixtures posees')) { const l = sortie.split('\n').find((x) => x.includes('FIXTURE:')) ?? 'pas de « fixtures posees »'; fail(`passe ${p} : fixtures non posées : ${sobre(l)}`, 4) }
    const avant = etat()
    if (avant.b1_status !== 'confirmed' || avant.b1_lien !== true || avant.b1_rembourse !== false) fail(`passe ${p} : B1 mal posée ${JSON.stringify(avant)}`, 4)
    const [x, y] = await Promise.all([call(), call()])
    const apres = etat()
    const rep = [x, y].sort((a, b) => a.s - b.s || Number(a.already) - Number(b.already))
    const delta = apres.lot_used - avant.lot_used
    const l1 = apres.b1_ligne
    if ([x, y].some((r) => r.s === 200 && r.noshow !== null) || l1.is_late_cancel === true) { await logout(); fail(`passe ${p} : pénalité ou annulation tardive déclenchée (noshow ${JSON.stringify([x, y].find((r) => r.s === 200)?.noshow)}, tardive ${l1.is_late_cancel}) : arrêt`, 4) }
    const ok = rep.every((r) => r.s === 200 && r.cancelled && r.noshow === null) && rep.filter((r) => r.already).length === 1 && delta === -1
      && l1.status === 'cancelled' && l1.rembourse === true && l1.is_late_cancel === false
    lignes.push({ p, ok })
    console.log(`passe ${String(p).padStart(2)} | ${rep.map((r) => `${r.s} ${r.c}`).join(' + ').padEnd(34)} | credits_used ${avant.lot_used} -> ${apres.lot_used} (delta ${delta}) | B1 ${l1.status}, lien ${l1.lien}, rembourse ${l1.rembourse}, tardive ${l1.is_late_cancel} | ${ok ? 'VERT' : 'ROUGE'}`)
  }
  await logout()
  const v = lignes.filter((l) => l.ok).length
  console.log(`TOTAL : ${v}/${PASSES} vertes, ${PASSES - v} rouges`)
  process.exit(v === PASSES ? 0 : 1)
} catch (e) {
  await logout()
  fail(`erreur technique : ${sobre(e)}`, e instanceof Illisible ? 3 : 2)
}
