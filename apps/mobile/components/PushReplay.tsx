import { useEffect, useState } from 'react'
import { useRouter, useSegments } from 'expo-router'
import * as Notifications from 'expo-notifications'
import { useAuthStore } from '../stores/useAuthStore'
import { GYM_MODE } from '../lib/gymResolver'
import { useActiveGymId } from '../lib/activeGym'
import { doitCompleterProfil } from '../lib/profilComplet'
import type { LectureProfilContact } from './profile/ProfileCompletionGate'
import type { PushRoute } from '../lib/messages/routing'
import { abonnerAuxTouchers, prendreRoutePrete } from '../lib/pushEnAttente'

/**
 * 🔴 GYM-407 — OUVRE LA ROUTE D'UN PUSH TOUCHÉ, QUAND L'APP EST PRÊTE.
 *
 * Monté comme FRÈRE de `<Slot />`, SOUS `UpdateRequiredGate` et `LegalAcceptanceGate` : il
 * n'existe que portes ouvertes (mise à jour obligatoire et conditions réglées). Le reste des
 * portes est lu ici :
 *   · `pret`   — l'initialisation de l'auth a rendu la main (posé par le `_layout`) ;
 *   · session  — pas connecté : la route attend la connexion (elle est abandonnée à la
 *     déconnexion, par `usePushNotifications`) ;
 *   · salle    — mode multi sans salle active : jamais d'écran sans salle ;
 *   · profil   — « Complète ton profil » à l'écran, ou profil pas encore lu : on attend,
 *     sinon la cible s'ouvrirait sous l'écran qui la recouvre.
 *
 * Au démarrage, la route ne part qu'une fois l'ACCUEIL CONNECTÉ atteint (groupe `(tabs)`),
 * après l'animation d'entrée : partir avant, c'est se faire remplacer par son
 * `router.replace('/(tabs)')`. Accueil dessous, cible dessus : le retour ramène à l'accueil.
 * Ensuite (app ouverte), un toucher part tout de suite, comme avant.
 */
export function PushReplay({ pret, lectureProfil }: { pret: boolean; lectureProfil: LectureProfilContact }) {
  const router = useRouter()
  const segments = useSegments()
  const userId = useAuthStore((s) => s.user?.id ?? null)
  const gymId = useActiveGymId()
  const [touchers, setTouchers] = useState(0)

  useEffect(() => abonnerAuxTouchers(() => setTouchers((n) => n + 1)), [])

  const profilRegle =
    lectureProfil.etat !== 'non_charge' && !doitCompleterProfil(lectureProfil.profil, lectureProfil.etat)
  const portesOuvertes = pret && !!userId && (GYM_MODE === 'single' || !!gymId) && profilRegle
  const surAccueilConnecte = (segments[0] as string | undefined) === '(tabs)'

  useEffect(() => {
    const prete = prendreRoutePrete({ portesOuvertes, surAccueilConnecte })
    if (!prete) return
    ouvrir(router, prete.route)
    // Vidée APRÈS navigation : un lancement normal suivant ne rouvrira pas cette cible.
    try {
      Notifications.clearLastNotificationResponse()
    } catch {
      // Sans conséquence : la notification est déjà marquée traitée dans ce processus.
    }
  }, [portesOuvertes, surAccueilConnecte, touchers, router])

  return null
}

function ouvrir(router: ReturnType<typeof useRouter>, route: PushRoute): void {
  // Les routes statiques restent vérifiées par `typedRoutes` ; seule la fiche du cours est
  // castée, comme avant l'extraction (GYM-407, lib/messages/routing.ts).
  if (route.startsWith('/session/')) router.push(route as never)
  else router.push(route as Exclude<PushRoute, `/session/${string}`>)
}
