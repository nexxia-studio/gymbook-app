import type { PushRoute } from './messages/routing'

/**
 * 🔴 GYM-407 — LE TOUCHER D'UN PUSH QUI LANCE L'APP, MIS EN ATTENTE.
 *
 * MESURÉ (staging, iPhone, 1.2.4) : app tuée, push touché → l'app s'ouvre sur l'ACCUEIL. Deux
 * causes : seul l'écouteur était branché (le toucher qui LANCE l'app n'était jamais lu), et
 * même lu, une navigation faite trop tôt est remplacée par l'animation d'entrée
 * (`router.replace('/(tabs)')`) ou n'a nulle part où aller derrière une porte fermée.
 *
 * La règle : une route de push ne part qu'une fois le DÉMARRAGE TERMINÉ, c'est-à-dire la
 * première arrivée sur l'accueil connecté (onglets), portes ouvertes. L'accueil est donc
 * dessous, et le retour y ramène. Après ce premier passage (app ouverte), un toucher part
 * tout de suite, depuis n'importe quel écran : comportement d'avant.
 *
 * ⚠️ UNE NOTIFICATION, UN TRAITEMENT. Le même toucher arrive souvent deux fois : par la
 * lecture au démarrage et par l'écouteur. `request.identifier` est la clé ; une notification
 * dont la route est partie ne repart plus.
 *
 * Module pur (aucun import React Native) : éprouvé par `tests/pushEnAttente.test.ts`.
 */

export type ContexteDemarrage = {
  /** Session lue, salle active (mode multi), mise à jour, conditions et profil réglés. */
  portesOuvertes: boolean
  /** L'écran affiché est l'accueil connecté (groupe `(tabs)`), après l'animation d'entrée. */
  surAccueilConnecte: boolean
}

export type RouteDePush = { id: string; route: PushRoute }

let enAttente: RouteDePush | null = null
let demarrageTermine = false
let dernierMembre: string | null = null
const traitees = new Set<string>()
const abonnes = new Set<() => void>()

/**
 * Un toucher de push, venu de l'écouteur ou de la lecture au démarrage. Sans effet pour une
 * notification déjà traitée. Deux touchers avant l'accueil : le dernier gagne.
 */
export function signalerToucher(id: string, route: PushRoute): void {
  if (traitees.has(id)) return
  if (enAttente?.id === id) return
  enAttente = { id, route }
  abonnes.forEach((f) => f())
}

/**
 * La route à ouvrir MAINTENANT, ou null. Rendue une seule fois : elle est marquée traitée.
 * Appelée à chaque changement d'écran, de porte ou de toucher.
 */
export function prendreRoutePrete(contexte: ContexteDemarrage): RouteDePush | null {
  if (!contexte.portesOuvertes) return null
  if (!demarrageTermine) {
    if (!contexte.surAccueilConnecte) return null
    demarrageTermine = true
  }
  const prete = enAttente
  if (!prete) return null
  enAttente = null
  traitees.add(prete.id)
  return prete
}

/**
 * Déconnexion : la route en attente est abandonnée (elle visait le membre qui s'en va) et le
 * prochain membre repasse par l'accueil avant tout push.
 */
export function abandonnerALaDeconnexion(): void {
  enAttente = null
  demarrageTermine = false
}

/**
 * Le membre connecté, à chaque changement. Seule la TRANSITION membre → personne abandonne la
 * route : au démarrage, le membre vaut null tant que la session n'est pas lue, et la route
 * d'un toucher qui a lancé l'app doit survivre à cette attente.
 */
export function observerMembre(userId: string | null): void {
  if (userId === null && dernierMembre !== null) abandonnerALaDeconnexion()
  dernierMembre = userId
}

/** Prévient d'un nouveau toucher (le composant qui navigue réévalue alors). */
export function abonnerAuxTouchers(f: () => void): () => void {
  abonnes.add(f)
  return () => { abonnes.delete(f) }
}

/** Tests uniquement. */
export function __resetPushEnAttente(): void {
  enAttente = null
  demarrageTermine = false
  dernierMembre = null
  traitees.clear()
  abonnes.clear()
}
