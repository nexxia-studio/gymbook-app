// GYM-432 lot 1 : relevé et verdict d'un scénario du harnais de concurrence (lu par run.sh). Aucune dépendance (node seul).
//   node releve.mjs <scenario> <dossier>   (dossier : s1.out, s2.out, mon.out, etat.out, et rejeu.out pour c2_deadlock)
// Codes de sortie : 0 = attendu (avant : défaut reproduit ; après : conforme), 1 = après NON conforme (KO),
//   5 = avant : défaut NON reproduit (le banc ne sait pas détecter), 6 = sonde KO (le harnais ne prouve pas la concurrence), 3 = sortie illisible.
// N'affiche aucun identifiant de vrai membre ni de vrai lot : seuls des UUID de fixture (d4320000-…) et des numéros de processus.
import { readFileSync, existsSync } from 'node:fs'

const [name, dir] = process.argv.slice(2)
const U0 = 3 // credits_used du lot de fixture après le débit de B1 (fixtures.sql le vérifie)

// Ligne B1 attendue selon le GAGNANT (empreinte : statut, cancelled_at posé, cancel_reason, is_late_cancel, credit_refunded_at posé, lien de débit).
// rembourse:false pour cancel_slot_atomic et mark_attendance_atomic : ils ne posent pas credit_refunded_at avant le lot 2 (à revoir au lot 2 :
// quand ils passeront par refund_booking_credit, ces deux valeurs deviennent true).
const LIGNE_CAB   = { status: 'cancelled', cancelled_at_set: true, cancel_reason: null, is_late_cancel: false, rembourse: true, lien: true }
const LIGNE_SLOT  = { status: 'cancelled', cancelled_at_set: true, cancel_reason: 'gym432 concurrence', rembourse: false, lien: true } // rembourse : à revoir au lot 2
const LIGNE_MARK  = { status: 'excused', cancelled_at_set: false, cancel_reason: null, rembourse: false, lien: true }                  // rembourse : à revoir au lot 2
const SC = {
  a_avant:  { kind: 'avant', used: U0 - 1, defaut: U0 - 2, titre: 'deux annulations de B1 : 2 crédits rendus' },
  b_avant:  { kind: 'avant', used: U0,     defaut: U0 - 1, titre: 'annulation contre débit : le débit de B2 est perdu' },
  c1_avant: { kind: 'avant', used: U0 - 1, defaut: U0 - 2, titre: 'annulation contre cancel_slot_atomic : 2 remboursements' },
  c2_avant: { kind: 'avant', used: U0 - 1, defaut: U0 - 2, titre: 'annulation contre mark_attendance_atomic(excused) : 2 remboursements' },
  // attente : S2 doit avoir attendu un verrou (d2 >= 1.5 s) ET le moniteur l'avoir vu ; remb : cancel_booking_atomic rembourse, le lien est
  // gardé ET credit_refunded_at posé ; b2sans : B2 (débit seulement) garde credit_refunded_at NULL.
  a_apres:     { kind: 'apres', used: U0 - 1, s1: /^cab:cancelled:refund=refunded$/, s2: /^cab:not_cancellable/, b1: 'cancelled', attente: true, remb: true , ligne: LIGNE_CAB },
  b_apres_o1:  { kind: 'apres', used: U0,     s1: /^cab:cancelled:refund=refunded$/, s2: /^debit:ok:lot_fixture=true$/, b1: 'cancelled', b2lien: true, b2sans: true, attente: true, remb: true , ligne: LIGNE_CAB },
  b_apres_o2:  { kind: 'apres', used: U0,     s1: /^debit:ok:lot_fixture=true$/, s2: /^cab:cancelled:refund=refunded$/, b1: 'cancelled', b2lien: true, b2sans: true, attente: true, remb: true , ligne: LIGNE_CAB },
  c1_apres_o1: { kind: 'apres', used: U0 - 1, s1: /^cab:cancelled:refund=refunded$/, s2: /^slot:cancelled:rembourses=0$/, b1: 'cancelled', s1status: 'cancelled', attente: true, remb: true , ligne: LIGNE_CAB },
  c1_apres_o2: { kind: 'apres', used: U0 - 1, s1: /^slot:cancelled:rembourses=1$/, s2: /^cab:not_cancellable/, b1: 'cancelled', s1status: 'cancelled', attente: true , ligne: LIGNE_SLOT },
  c2_apres_o1: { kind: 'apres', used: U0 - 1, s1: /^cab:cancelled:refund=refunded$/, s2: /^mark:ERR:(P0001:INVALID_SOURCE_STATUS|40P01:)/, b1: 'cancelled', attente: true, remb: true , ligne: LIGNE_CAB },
  c2_apres_o2: { kind: 'apres', used: U0 - 1, s1: /^mark:updated:mouvement=refunded$/, s2: /^cab:(not_cancellable|ERR:40P01:)/, b1: 'excused', attente: true , ligne: LIGNE_MARK },
  c2_deadlock: { kind: 'apres', used: U0 - 1, deadlock: true, croise: true },
  // Sondes du harnais : fonctions DÉJÀ déployées, donc vertes avant la migration. Elles prouvent que l'API laisse deux connexions
  // se bloquer (attente de verrou) et se croiser en interblocage ; sans elles, un « après » rouge ne prouverait rien sur le harnais.
  sonde_blocage:  { kind: 'sonde', used: U0 - 1 },
  sonde_deadlock: { kind: 'sonde', used: U0 - 1, deadlock: true, croise: true },
}
try {
const sc = SC[name]
if (!sc) { console.error('scénario inconnu : ' + name); process.exit(3) }

function lire(f) {
  const p = `${dir}/${f}`
  if (!existsSync(p)) return null
  const t = readFileSync(p, 'utf8')
  const a = t.indexOf('['), b = t.lastIndexOf(']')
  if (a < 0 || b < a) return { brut: t }
  try { return JSON.parse(t.slice(a, b + 1))[0] } catch { return { brut: t } }
}
const s1 = lire('s1.out'), s2 = lire('s2.out'), mon = lire('mon.out'), etat = lire('etat.out'), rejeu = sc.deadlock && sc.kind === 'apres' ? lire('rejeu.out') : null
const illisible = []
if (!s1?.sortie) illisible.push('S1'); if (!s2?.sortie) illisible.push('S2')
if (!etat?.releve) illisible.push('etat')
if (sc.deadlock && sc.kind === 'apres' && !rejeu?.sortie) illisible.push('rejeu')
if (illisible.length) {
  console.log(`[${name}] sortie illisible : ${illisible.join(', ')}`)
  for (const [k, v] of [['S1', s1], ['S2', s2], ['etat', etat], ['rejeu', rejeu]]) if (v?.brut) console.log(`--- ${k} (brut, 600 premiers caractères)\n${v.brut.slice(0, 600)}`)
  process.exit(3)
}

// ── Chronologie fusionnée (secondes depuis le premier évènement, horloge du serveur).
const evs = []
for (const [lab, s] of [['S1', s1.sortie], ['S2', s2.sortie]]) for (const e of s.ev) evs.push({ lab, t: e.t, e: e.e })
if (rejeu) for (const e of rejeu.sortie.ev) evs.push({ lab: 'RJ', t: e.t, e: e.e })
evs.sort((x, y) => x.t - y.t)
const t0 = evs[0].t
console.log(`[${name}] chronologie (serveur, secondes)`)
for (const e of evs) console.log(`  +${(e.t - t0).toFixed(2).padStart(6)}  ${e.lab}  ${e.e.replace(/^S[12] /, '')}`)

// ── Preuve du chevauchement : deux connexions distinctes, intervalles qui se recouvrent, attente de la session bloquée.
const iv = (s) => [Math.min(...s.ev.map(x => x.t)), Math.max(...s.ev.map(x => x.t))]
const [a1, b1] = iv(s1.sortie), [a2, b2] = iv(s2.sortie)
const chev = Math.max(0, Math.min(b1, b2) - Math.max(a1, a2))
const duree = (s) => {
  const i = s.ev.findIndex(x => /appel/.test(x.e)), j = s.ev.findIndex(x => /^res=/.test(x.e))
  return i >= 0 && j > i ? s.ev[j].t - s.ev[i].t : null
}
const d1 = duree(s1.sortie), d2 = duree(s2.sortie)
console.log(`  connexions : S1 pid ${s1.sortie.pid}, S2 pid ${s2.sortie.pid}${s1.sortie.pid !== s2.sortie.pid ? ' (distinctes)' : ' (IDENTIQUES : preuve KO)'}`)
console.log(`  recouvrement S1/S2 : ${chev.toFixed(2)} s ; durée de l'appel S1 ${d1 == null ? '-' : d1.toFixed(2) + ' s'}, S2 ${d2 == null ? '-' : d2.toFixed(2) + ' s'}`)
if (mon?.moniteur) {
  const m = mon.moniteur
  console.log(`  moniteur (3e connexion) : ${m.attentes} échantillon(s) de session en attente de verrou` +
    (m.attentes ? `, de +${(m.premiere - t0).toFixed(2)} s à +${(m.derniere - t0).toFixed(2)} s, ${JSON.stringify(m.echantillons)}` : ''))
} else console.log('  moniteur : sortie illisible')

// ── Verdict.
const E = etat.releve.etat
// Moniteur : un échantillon où `a` attend un verrou tenu par `b` (numéros de processus serveur).
const echs = mon?.moniteur?.echantillons ?? []
const bloquePar = (a, b) => echs.some(x => x.bloque === a && Array.isArray(x.par) && x.par.includes(b))
const p1 = s1.sortie.pid, p2 = s2.sortie.pid
const ecartLigne = (att) => Object.entries(att).filter(([k, v]) => JSON.stringify(E.b1_ligne?.[k] ?? null) !== JSON.stringify(v)).map(([k, v]) => `B1.${k}=${JSON.stringify(E.b1_ligne?.[k] ?? null)} (attendu ${JSON.stringify(v)})`)
const res = (s) => (s.ev.find(x => /^res=/.test(x.e))?.e ?? 'res=-').slice(4)
const t1 = res(s1.sortie), t2 = res(s2.sortie), tr = rejeu ? res(rejeu.sortie) : null
console.log(`  relevé final : credits_used du lot de fixture = ${E.lot_used} (départ ${U0}) ; B1 ${E.b1_status} lien=${E.b1_lien} ; B2 ${E.b2_status} lien=${E.b2_lien} ; créneau 1 ${E.s1_status}`)
console.log(`  résultats : S1 ${t1} | S2 ${t2}${tr ? ' | rejeu ' + tr : ''}`)

const marqueurAbsent = evs.some(x => /MARQUEUR DE S1 ABSENT/.test(x.e))
const rcKO = { sonde: 6, avant: 5, apres: 1 }[sc.kind]
let rc = 0, verdict
if (marqueurAbsent) {
  // Passage à vide : S2 n'a jamais vu S1, rien n'a été mis en concurrence. Aucun verdict n'a de valeur.
  verdict = (sc.kind === 'sonde' ? 'SONDE KO' : 'KO') + ' : PASSAGE A VIDE, marqueur de S1 absent (S2 n\'a pas pu se caler sur S1)'
  rc = rcKO
} else
if (sc.kind === 'sonde') {
  const ko = []
  if (s1.sortie.pid === s2.sortie.pid) ko.push('une seule connexion')
  if (E.lot_used !== sc.used) ko.push(`credits_used = ${E.lot_used}, attendu ${sc.used}`)
  if (sc.deadlock) {
    const d1x = /:40P01:/.test(t1), d2x = /:40P01:/.test(t2)
    if (d1x === d2x) ko.push(`40P01 attendu sur exactement une session (S1 ${d1x}, S2 ${d2x})`)
    else console.log(`  interblocage : victime = ${d1x ? 'S1 (mark_attendance_atomic)' : 'S2 (cancel_slot_atomic)'}`)
    if (!(chev > 0)) ko.push('aucun chevauchement des deux sessions')
  } else {
    if (!/^mark:updated:mouvement=refunded$/.test(t1)) ko.push(`S1 : ${t1}`)
    if (!/^slot:cancelled:rembourses=0$/.test(t2)) ko.push(`S2 : ${t2}`)
    if (d2 == null || d2 < 1.5) ko.push(`S2 n'a pas attendu (appel ${d2 == null ? '-' : d2.toFixed(2)} s, attendu au moins 1.5 s : ~2 s)`)
    if (!bloquePar(p2, p1)) ko.push('le moniteur n\'a pas vu S2 bloquée par S1')
  }
  if (sc.croise && !(bloquePar(p1, p2) && bloquePar(p2, p1))) ko.push('le moniteur n\'a pas vu les deux blocages croisés (S1 par S2 ET S2 par S1)')
  if (ko.length) { verdict = 'SONDE KO : ' + ko.join(' ; '); rc = 6 } else verdict = 'SONDE OK : ' + (sc.deadlock ? 'les deux connexions se croisent et Postgres en annule une (40P01)' : 'S2 attend réellement le verrou de S1')
} else if (sc.kind === 'avant') {
  if (E.lot_used === sc.defaut) verdict = `ROUGE (défaut reproduit) : ${sc.titre} ; credits_used = ${E.lot_used}, attendu ${sc.used}`
  else { verdict = `NON REPRODUIT : credits_used = ${E.lot_used}, défaut attendu à ${sc.defaut} (correct = ${sc.used})`; rc = 5 }
} else {
  const absentes = [t1, t2, tr].filter(Boolean).filter(t => /ERR:42883|does not exist/.test(t))
  const ko = []
  if (absentes.length) ko.push(`fonction absente (${absentes.length} appel(s) en erreur 42883)`)
  if (E.lot_used !== sc.used) ko.push(`credits_used = ${E.lot_used}, attendu ${sc.used}`)
  if (sc.attente) {
    if (d2 == null || d2 < 1.5) ko.push(`S2 n'a pas attendu un verrou (appel ${d2 == null ? '-' : d2.toFixed(2)} s, attendu >= 1.5 s)`)
    if (!bloquePar(p2, p1)) ko.push('le moniteur n\'a pas vu S2 bloquée par S1 (pid)')
  }
  if (sc.ligne) ko.push(...ecartLigne(sc.ligne))
  if (sc.croise && !(bloquePar(p1, p2) && bloquePar(p2, p1))) ko.push('le moniteur n\'a pas vu les deux blocages croisés (S1 par S2 ET S2 par S1)')
  if (sc.remb && !(E.b1_lien === true && E.b1_rembourse === true)) ko.push(`remboursé = lien gardé ET credit_refunded_at posé : lien=${E.b1_lien}, date posée=${E.b1_rembourse}`)
  if (sc.b2sans && E.b2_rembourse !== false) ko.push(`B2 : credit_refunded_at devrait être NULL (posé=${E.b2_rembourse})`)
  if (sc.deadlock) {
    if (!(chev > 0)) ko.push('aucun chevauchement des deux sessions')
    const d1x = /:40P01:/.test(t1), d2x = /:40P01:/.test(t2)
    if (d1x === d2x) ko.push(`40P01 attendu sur exactement une session (S1 ${d1x}, S2 ${d2x})`)
    else {
      console.log(`  interblocage : victime = ${d1x ? 'S1 (mark_attendance_atomic)' : 'S2 (cancel_booking_atomic)'}`)
      if (d1x && !(/^cab:cancelled:refund=refunded$/.test(t2) && E.b1_status === 'cancelled' && E.b1_lien === true && E.b1_rembourse === true)) ko.push('victime S1 : S2 devait annuler B1 avec remboursement (lien gardé, date posée)')
      if (d2x && !(/^mark:ok$/.test(t1) && E.b1_status === 'excused')) ko.push('victime S2 : S1 devait pointer B1 excusée')
      // Dans les deux cas le rejeu doit dire not_cancellable (le gagnant a déjà écrit : annulée ou excusée).
      if (d1x && !/^cab:not_cancellable/.test(tr)) ko.push(`rejeu : not_cancellable attendu (S2 a gagné), obtenu ${tr}`)
      if (d2x && !/^cab:not_cancellable/.test(tr)) ko.push(`rejeu : not_cancellable attendu (S1, le pointage, a gagné), obtenu ${tr}`)
      ko.push(...ecartLigne(d1x ? LIGNE_CAB : LIGNE_MARK))
    }
  } else {
    if (!sc.s1.test(t1)) ko.push(`S1 : ${t1}`)
    if (!sc.s2.test(t2)) ko.push(`S2 : ${t2}`)
    if (E.b1_status !== sc.b1) ko.push(`B1 ${E.b1_status}, attendu ${sc.b1}`)
    if (sc.b2lien && E.b2_lien !== true) ko.push('B2 sans lien de débit : débit perdu')
    if (sc.s1status && E.s1_status !== sc.s1status) ko.push(`créneau 1 ${E.s1_status}, attendu ${sc.s1status}`)
    if (/ERR:40P01/.test(t1 + t2)) console.log('  noté : le perdant a été annulé en 40P01 (sans écriture)')
  }
  if (ko.length) { verdict = 'KO : ' + ko.join(' ; '); rc = 1 } else verdict = 'OK : un seul remboursement, aucun débit perdu'
}
console.log(`[${name}] ${verdict}\n`)
process.exit(rc)
} catch (e) {
  console.error(`[${name}] ERREUR releve.mjs : ${e && e.stack ? e.stack : e}`)
  process.exit(3)
}
