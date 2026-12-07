// GYM-407 — toucher d'un push app FERMÉE : la route attend l'accueil connecté, une seule fois.
//
//     cd apps/mobile && npx tsx tests/pushEnAttente.test.ts
//
// ⚠️ SCRIPT À CORPS DE MODULE, comme les autres tests de ce dossier.
import {
  __resetPushEnAttente,
  abandonnerALaDeconnexion,
  observerMembre,
  prendreRoutePrete,
  signalerToucher,
  type ContexteDemarrage,
} from '../lib/pushEnAttente'

let failures = 0
function check(label: string, cond: boolean, detail = ''): void {
  if (cond) console.log(`  ✓ ${label}`)
  else { failures++; console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`) }
}

const FERMEES: ContexteDemarrage = { portesOuvertes: false, surAccueilConnecte: false }
const ANIMATION: ContexteDemarrage = { portesOuvertes: true, surAccueilConnecte: false }
const ACCUEIL: ContexteDemarrage = { portesOuvertes: true, surAccueilConnecte: true }
const AILLEURS: ContexteDemarrage = { portesOuvertes: true, surAccueilConnecte: false }

console.log('1. Lancement par le toucher : la route attend l\'accueil connecté')
__resetPushEnAttente()
signalerToucher('notif-1', '/messages')
check('portes fermées (connexion, conditions, mise à jour) : rien', prendreRoutePrete(FERMEES) === null)
check('animation d\'entrée, portes ouvertes : rien', prendreRoutePrete(ANIMATION) === null)
const r1 = prendreRoutePrete(ACCUEIL)
check('accueil connecté : la route sort', r1?.route === '/messages' && r1?.id === 'notif-1', JSON.stringify(r1))
check('une seule fois', prendreRoutePrete(ACCUEIL) === null)

console.log('2. Même notification par l\'écouteur ET la lecture au démarrage : un seul traitement')
__resetPushEnAttente()
signalerToucher('notif-2', '/(tabs)/bookings')
signalerToucher('notif-2', '/(tabs)/bookings')
check('en attente une fois', prendreRoutePrete(ACCUEIL)?.id === 'notif-2')
signalerToucher('notif-2', '/(tabs)/bookings')
check('déjà traitée : ignorée ensuite', prendreRoutePrete(ACCUEIL) === null)

console.log('3. App ouverte (démarrage terminé) : la route sort tout de suite, quel que soit l\'écran')
__resetPushEnAttente()
check('accueil atteint une fois, rien à faire', prendreRoutePrete(ACCUEIL) === null)
signalerToucher('notif-3', '/profile/subscription')
check('depuis un autre écran : la route sort', prendreRoutePrete(AILLEURS)?.route === '/profile/subscription')
signalerToucher('notif-3b', '/messages')
check('portes refermées en cours de session : elle attend', prendreRoutePrete(FERMEES) === null)
check('portes rouvertes : elle sort', prendreRoutePrete(AILLEURS)?.id === 'notif-3b')

console.log('4a. Déconnexion : la route en attente est abandonnée')
__resetPushEnAttente()
check('démarrage terminé', prendreRoutePrete(ACCUEIL) === null)
signalerToucher('notif-4', '/messages')
abandonnerALaDeconnexion()

check('écran de connexion : rien', prendreRoutePrete(FERMEES) === null)
check('reconnecté, accueil : toujours rien (abandonnée)', prendreRoutePrete(ACCUEIL) === null)
signalerToucher('notif-4', '/messages')
check('abandonnée n\'est pas traitée : un nouveau toucher la rouvre', prendreRoutePrete(ACCUEIL)?.id === 'notif-4')

console.log('4b. Déconnexion : le membre suivant repasse par l\'accueil avant tout push')
__resetPushEnAttente()
check('démarrage terminé', prendreRoutePrete(ACCUEIL) === null)
abandonnerALaDeconnexion()
signalerToucher('notif-4b', '/messages')

check('reconnecté, encore sur l\'animation : rien', prendreRoutePrete(AILLEURS) === null)
check('accueil atteint : la route sort', prendreRoutePrete(ACCUEIL)?.id === 'notif-4b')

console.log('4c. Membre observé : seule la transition membre → personne abandonne')
__resetPushEnAttente()
observerMembre(null)
signalerToucher('notif-4c', '/messages')
observerMembre(null)

check('démarrage à null, session encore lue : la route est gardée', prendreRoutePrete(ACCUEIL)?.id === 'notif-4c')

__resetPushEnAttente()
observerMembre('membre-a')
check('membre A, démarrage terminé', prendreRoutePrete(ACCUEIL) === null)
signalerToucher('notif-4d', '/messages')
observerMembre('membre-a')
observerMembre(null)

check('A → personne : la route est abandonnée', prendreRoutePrete(ACCUEIL) === null)

console.log('5. Deux touchers avant l\'accueil : le dernier gagne, un seul push')
__resetPushEnAttente()
signalerToucher('notif-5a', '/messages')
signalerToucher('notif-5b', '/(tabs)/profile')
check('le dernier', prendreRoutePrete(ACCUEIL)?.id === 'notif-5b')
check('pas de second push', prendreRoutePrete(ACCUEIL) === null)

console.log('6. Pas connecté au lancement : la route attend la fin de la connexion')
__resetPushEnAttente()
signalerToucher('notif-6', '/messages')
check('écran de connexion', prendreRoutePrete(FERMEES) === null)
check('connecté, accueil', prendreRoutePrete(ACCUEIL)?.id === 'notif-6')

if (failures > 0) { console.log(`\n${failures} échec(s)`); process.exit(1) }
console.log('\n✅ pushEnAttente : tout passe')
