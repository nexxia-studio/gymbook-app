import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { useActiveGymId } from '../lib/activeGym'
import { groupDayEntries, type DayEntry } from '../lib/openGymGroup'
import { reuseUnchangedSlots } from '../lib/scheduleReuse'
import { mapScheduleRow } from '../lib/scheduleRow'
import { getBookingHorizonDays, DEFAULT_HORIZON_DAYS } from '../lib/gymProfile'
import { showScheduleSkeleton } from '../lib/scheduleLoading'

/**
 * GYM-242 — les trois périodes proposées au membre.
 *
 * ⚠️ « PLUS TARD » EST NÉ DE L'ÉLARGISSEMENT DE L'HORIZON. Sur 14 jours, « cette semaine »
 * et « semaine prochaine » couvraient TOUT le planning. Sur 30, elles n'en couvrent plus
 * que la moitié, et rien ne permettait d'atteindre le reste : le filtre serait devenu un
 * piège — l'activer aurait CACHÉ des cours sans dire qu'il en existe d'autres.
 */
export type PeriodFilter = 'current' | 'next' | 'later'

export interface ScheduleSlot {
  id: string
  activityId: string
  startsAt: string
  date: string
  dayOfWeek: number
  time: string
  endTime: string
  activity: string
  coach: string
  duration: number
  capacity: number
  booked: number
  color: string
  /** GYM-220 — activities.icon (nom de composant lucide). Vide/inconnu → icône par défaut. */
  icon: string | null
  /**
   * GYM-228 — activité en ACCÈS LIBRE (pas de coach, GYM-229). Critère de regroupement.
   *
   * ⚠️ Repli sur `true` : une activité lue avant la migration GYM-229 garde le
   * comportement historique (une carte par créneau). Replier sur `false` agrégerait des
   * cours collectifs sous une carte « Open Gym ».
   */
  requiresCoach: boolean
  /** GYM-435 — cours gratuit (`activities.is_free === true`). Base sans la colonne → false. */
  isFree: boolean
}

export interface DaySection {
  date: Date
  dateStr: string
  /**
   * GYM-228 — entrées de la journée : un cours normal, ou UNE carte agrégée pour tous les
   * créneaux d'une même activité en accès libre. La SectionList rend donc un type
   * discriminé, pas des créneaux bruts : sans cela, les 14 créneaux Open Gym générés
   * chaque jour repousseraient le premier vrai cours hors de l'écran.
   */
  data: DayEntry<ScheduleSlot>[]
}

// GYM-241 / GYM-93 — `getGymMonday` remplace le `getMonday` local, qui lisait le fuseau
// du TÉLÉPHONE. Les frontières de semaine se calculent sur l'horloge de la SALLE.
import { formatDateStr as formatDateStrTz, getGymMonday } from '../utils/timezone'

function toDateStr(d: Date): string {
  return formatDateStrTz(d)
}

export function useSchedule() {
  // GYM-289 — la salle vient de la source unique, plus de la constante de build.
  // ⚠️ `null` = pas encore résolue : on NE REQUÊTE PAS. Une requête sans filtre
  // `gym_id` rendrait les créneaux de TOUTES les salles.
  const gymId = useActiveGymId()
  const [allSlots, setAllSlots] = useState<ScheduleSlot[]>([])
  // GYM-441 — salle dont une lecture a abouti en dernier. Le squelette ne s'affiche que
  // tant qu'elle diffère de la salle active : un rechargement (30 s, temps réel, tirer pour
  // rafraîchir) garde la liste montée, et donc la position du membre.
  const [loadedGymId, setLoadedGymId] = useState<string | null>(null)
  const isLoading = showScheduleSkeleton(gymId, loadedGymId)
  // GYM-441 — salle active, lue par une lecture qui se termine (voir `fetchSlots`).
  const activeGymId = useRef(gymId)
  activeGymId.current = gymId
  // GYM-242 — MULTI-SÉLECTION. Un filtre unique obligeait à basculer d'un coach à l'autre ;
  // Nico veut voir « Marie ET Julie ». C'est l'acquis de GYM-128 côté dashboard, porté ici.
  // Liste VIDE = aucun filtre, jamais `null` : une seule forme à tester chez l'appelant.
  const [activityFilters, setActivityFilters] = useState<string[]>([])
  const [coachFilters, setCoachFilters] = useState<string[]>([])
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter | null>(null)
  // Horizon de la salle. Initialisé au défaut plutôt qu'à 0 : le premier rendu se fait
  // AVANT la lecture, et un horizon de 0 afficherait brièvement un planning vide.
  const [horizonDays, setHorizonDays] = useState(DEFAULT_HORIZON_DAYS)

  const fetchSlots = useCallback(async () => {
    // ⚠️ SANS SALLE, ON NE REQUÊTE PAS — on n'affiche pas non plus un chargement infini.
    // Le cas n'existe qu'en mode `multi`, entre l'ouverture de session et l'arrivée du
    // profil ; en `single` la salle est posée avant le premier rendu.
    if (!gymId) return
    try {
      // 🔴 GYM-242 — C'ÉTAIT LA CAUSE. `end.setDate(end.getDate() + 14)` : quatorze jours
      // écrits en dur. Le 19 août + 14 = le 2 septembre, très exactement la limite que Nico
      // a constatée. La valeur vient désormais de nexxia_gyms.booking_horizon_days.
      //
      // ⚠️ REPLI PLUTÔT QUE PLANNING VIDE : `getBookingHorizonDays` ne renvoie jamais
      // `null` — hors ligne ou avant l'établissement de la session, elle rend le défaut.
      // Un membre dans le métro doit voir un planning, pas une app qui a l'air cassée.
      const days = await getBookingHorizonDays()
      setHorizonDays(days)

      const start = new Date()
      start.setHours(0, 0, 0, 0)
      const end = new Date(start)
      end.setDate(end.getDate() + days)

      // ⚠️ GYM-435 — `activities(*)` et NON une liste de colonnes : une colonne inconnue
      // (`is_free` absente de la prod avant GYM-428) donne un 400 PostgREST qui vide le
      // planning en silence. Colonne absente → clé absente → payant (`isFreeActivity`).
      const { data, error } = await supabase
        .from('time_slots')
        .select(`
          id, activity_id, starts_at, ends_at, capacity, bookings_count,
          activities(*),
          coaches(name)
        `)
        .eq('gym_id', gymId)
        .gte('starts_at', start.toISOString())
        .lt('starts_at', end.toISOString())
        .neq('status', 'cancelled')
        .order('starts_at')

      if (error) throw error
      // GYM-441 — réponse d'une salle quittée entre-temps : l'ignorer, sinon ses cours
      // s'afficheraient sous la nouvelle salle (ou son squelette resterait affiché).
      if (activeGymId.current !== gymId) return

      // GYM-441 — les cours inchangés gardent leur objet : leurs cartes mémorisées ne se
      // redessinent pas à chaque rechargement.
      const fresh = (data ?? []).map((row: Record<string, unknown>) => mapScheduleRow(row))
      setAllSlots((prev) => reuseUnchangedSlots(prev, fresh))
    } catch (e) {
      console.error('Failed to fetch schedule', e)
    } finally {
      // Même en échec : le squelette ne doit pas tourner indéfiniment.
      if (activeGymId.current === gymId) setLoadedGymId(gymId)
    }
  }, [gymId])

  useEffect(() => { fetchSlots() }, [fetchSlots])

  // Realtime: refresh on time_slots + bookings changes for this gym
  // Fallback polling every 30s in case Realtime fails (network drop, missed event)
  useEffect(() => {
    // 🔴 GYM-289 — LE TEMPS RÉEL EST LE POINT LE PLUS DÉLICAT DU LOT.
    //
    // Un canal Supabase ne se « purge » pas : son filtre est figé à la souscription,
    // côté serveur. Laisser ouvert un canal filtré sur l'ancienne salle, c'est continuer
    // de POUSSER À CE MEMBRE LES ÉVÉNEMENTS D'UN AUTRE CLIENT — les réservations des
    // membres d'une salle où il n'a rien à voir. Il faut donc FERMER et ROUVRIR.
    //
    // C'est exactement ce que fait cet effet, et la chaîne qui le garantit tient en trois
    // maillons qu'il ne faut pas casser :
    //   1. `fetchSlots` dépend de `gymId` ;
    //   2. cet effet dépend de `fetchSlots` ;
    //   3. son `return` appelle `supabase.removeChannel`.
    // Changement de salle → nouvelle `fetchSlots` → nettoyage (canal fermé, polling
    // arrêté) → nouvelle souscription sur la nouvelle salle. Montage et démontage passent
    // par le même chemin.
    //
    // ⚠️ ET LE NOM DU CANAL PORTE LA SALLE. Deux canaux de même nom seraient fusionnés
    // par le client Supabase : l'ancien survivrait au changement, et le filtre serveur
    // resterait celui de la salle quittée. Le nom doit varier pour que la fermeture soit
    // réelle.
    if (!gymId) return
    const channel = supabase
      .channel(`schedule-${gymId}`)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'time_slots', filter: `gym_id=eq.${gymId}` }, (payload) => {
        const deletedId = (payload.old as { id?: string } | null)?.id
        console.log('[Realtime] Schedule time_slots DELETE:', deletedId)
        if (deletedId) {
          setAllSlots((prev) => prev.filter((s) => s.id !== deletedId))
        }
        fetchSlots()
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'time_slots', filter: `gym_id=eq.${gymId}` }, (payload) => {
        console.log('[Realtime] Schedule time_slots INSERT:', payload.new)
        fetchSlots()
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'time_slots', filter: `gym_id=eq.${gymId}` }, (payload) => {
        console.log('[Realtime] Schedule time_slots UPDATE:', payload.new)
        fetchSlots()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings', filter: `gym_id=eq.${gymId}` }, (payload) => {
        console.log('[Realtime] Schedule bookings:', payload.eventType)
        fetchSlots()
      })
      .subscribe((status) => {
        console.log('[Realtime] Schedule subscription:', status)
      })

    const pollingInterval = setInterval(() => {
      fetchSlots()
    }, 30000)

    return () => {
      supabase.removeChannel(channel)
      clearInterval(pollingInterval)
    }
  }, [fetchSlots])

  const filteredSlots = useMemo(() => {
    let result = allSlots

    // Multi-sélection : une liste vide ne filtre RIEN (elle ne vide pas le planning).
    if (activityFilters.length > 0) result = result.filter((s) => activityFilters.includes(s.activity))
    if (coachFilters.length > 0) result = result.filter((s) => coachFilters.includes(s.coach))

    if (periodFilter) {
      const monday = getGymMonday()
      const nextMonday = new Date(monday)
      nextMonday.setDate(nextMonday.getDate() + 7)
      const afterNext = new Date(monday)
      afterNext.setDate(afterNext.getDate() + 14)

      if (periodFilter === 'current') {
        const endStr = toDateStr(new Date(nextMonday.getTime() - 86400000))
        result = result.filter((s) => s.date <= endStr)
      } else if (periodFilter === 'next') {
        const startStr = toDateStr(nextMonday)
        const endStr = toDateStr(new Date(afterNext.getTime() - 86400000))
        result = result.filter((s) => s.date >= startStr && s.date <= endStr)
      } else {
        // « Plus tard » = tout ce qui reste jusqu'au bout de l'horizon. BORNE OUVERTE côté
        // fin, volontairement : c'est déjà la requête qui borne à l'horizon de la salle.
        // Poser ici une seconde borne créerait deux sources de vérité pour la même limite.
        const startStr = toDateStr(afterNext)
        result = result.filter((s) => s.date >= startStr)
      }
    }

    return result
  }, [allSlots, activityFilters, coachFilters, periodFilter])

  const groupedByDay = useMemo<DaySection[]>(() => {
    const map = new Map<string, ScheduleSlot[]>()
    for (const slot of filteredSlots) {
      if (!map.has(slot.date)) map.set(slot.date, [])
      map.get(slot.date)!.push(slot)
    }
    return Array.from(map.entries()).map(([dateStr, daySlots]) => {
      const [y, mo, d] = dateStr.split('-').map(Number)
      // ⚠️ REGROUPEMENT APRÈS FILTRAGE : la carte agrégée ne doit annoncer que des
      // créneaux réellement affichés. Grouper avant, puis filtrer, laisserait une
      // amplitude « de 7h à 22h » au-dessus de deux créneaux survivants.
      return { date: new Date(y, mo - 1, d), dateStr, data: groupDayEntries(daySlots) }
    })
  }, [filteredSlots])

  const resetFilters = useCallback(() => {
    setActivityFilters([])
    setCoachFilters([])
    setPeriodFilter(null)
  }, [])

  /** Bascule une valeur dans une liste — même geste pour les activités et les coachs. */
  const toggleActivity = useCallback((name: string) => {
    setActivityFilters((prev) => (prev.includes(name) ? prev.filter((v) => v !== name) : [...prev, name]))
  }, [])
  const toggleCoach = useCallback((name: string) => {
    setCoachFilters((prev) => (prev.includes(name) ? prev.filter((v) => v !== name) : [...prev, name]))
  }, [])

  const hasActiveFilters = activityFilters.length > 0 || coachFilters.length > 0 || periodFilter !== null
  /** Nombre de filtres actifs, annoncé sur le bouton : la période compte pour un. */
  const activeFilterCount = activityFilters.length + coachFilters.length + (periodFilter ? 1 : 0)

  /**
   * GYM-242 — « Plus tard » a-t-il quelque chose à montrer ?
   *
   * ⚠️ MESURÉ SUR LES CRÉNEAUX RÉELS, pas déduit de l'horizon. Avec un horizon court (une
   * salle qui règle 7 jours), ou simplement un planning pas encore rempli au-delà de deux
   * semaines, l'option ne renverrait RIEN — un filtre qui vide l'écran sans expliquer
   * pourquoi. Elle est alors masquée : proposer un geste qui ne peut rien donner est le
   * défaut que ce lot corrige, pas un défaut qu'il installe ailleurs.
   */
  const laterAvailable = useMemo(() => {
    const monday = getGymMonday()
    const afterNext = new Date(monday)
    afterNext.setDate(afterNext.getDate() + 14)
    const startStr = toDateStr(afterNext)
    return allSlots.some((s) => s.date >= startStr)
  }, [allSlots])

  // Extract unique coaches from fetched data
  const coaches = useMemo(() => {
    const names = new Set(allSlots.map((s) => s.coach))
    return Array.from(names).filter(Boolean)
  }, [allSlots])

  // GYM-216 — activités du planning, dérivées des créneaux comme les coachs.
  // Les pastilles de filtre étaient écrites en dur (« Open Gym », « HIIT / Hyrox ») :
  // les 4 autres activités de la salle étaient donc impossibles à filtrer.
  const activities = useMemo(() => {
    const names = new Set(allSlots.map((s) => s.activity))
    return Array.from(names).filter(Boolean).sort((a, b) => a.localeCompare(b))
  }, [allSlots])

  return {
    allSlots, filteredSlots, groupedByDay, isLoading,
    activityFilters, toggleActivity,
    coachFilters, toggleCoach,
    periodFilter, setPeriodFilter,
    laterAvailable, horizonDays,
    resetFilters, hasActiveFilters, activeFilterCount,
    coaches, activities, refetch: fetchSlots,
  }
}
