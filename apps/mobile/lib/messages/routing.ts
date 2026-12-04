// GYM-391 — où mène un message : depuis la boîte (écran Messages) et depuis un push.
// Logique pure : ni React, ni routeur, ni Supabase. Les deux tables sont DISTINCTES et le
// restent : les types écrits dans `public.notifications` ne sont pas ceux des push.

import { isUuid } from './data'

export type MessageDestination =
  | { kind: 'session'; slotId: string } // /session/[id]
  | { kind: 'bookings' } // /(tabs)/bookings
  | { kind: 'subscription' } // /profile/subscription
  | { kind: 'profile' } // /(tabs)/profile
  | { kind: 'detail' } // /messages/[id] — le message en entier

const SLOT_TYPES: ReadonlySet<string> = new Set([
  'booking_confirmed',
  'waitlist_promoted',
  'session_cancelled_by_gym',
  'session_updated_by_gym',
])

const SUBSCRIPTION_TYPES: ReadonlySet<string> = new Set([
  'subscription_activated',
  'subscription_payment_failed',
  'subscription_stopped_by_gym',
  'credits_purchased',
])

/** Ce type mène-t-il à la fiche d'un cours, donc dépend-il de l'heure de ce cours ? */
export function messageNeedsSlotTime(type: string | null | undefined): boolean {
  return typeof type === 'string' && SLOT_TYPES.has(type)
}

/**
 * Le `slot_id` dont l'écran doit charger l'heure avant de router, ou null s'il n'y a rien à
 * charger : type sans cours, ou `data` (JSON non fiable) sans `slot_id` exploitable.
 * ⚠️ Seul un uuid passe : la valeur part dans une requête puis dans une route.
 */
export function messageSlotId(type: string | null | undefined, data: unknown): string | null {
  if (!messageNeedsSlotTime(type)) return null
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null
  const slotId = (data as Record<string, unknown>).slot_id
  return isUuid(slotId) ? slotId : null
}

/**
 * Destination d'un message touché dans la boîte. `slotStartsAt` est l'heure de début du
 * cours chargée par l'écran (absente, null ou illisible = cours introuvable ou heure
 * inconnue). Un cours déjà commencé compte comme passé.
 */
export function messageDestination(
  type: string | null | undefined,
  data: unknown,
  context: { now: Date; slotStartsAt?: string | null },
): MessageDestination {
  if (messageNeedsSlotTime(type)) {
    const slotId = messageSlotId(type, data)
    const startsAt = typeof context.slotStartsAt === 'string' ? new Date(context.slotStartsAt).getTime() : NaN
    // Une comparaison avec NaN est fausse : heure illisible → Mes réservations.
    return slotId !== null && startsAt > context.now.getTime() ? { kind: 'session', slotId } : { kind: 'bookings' }
  }
  if (typeof type !== 'string') return { kind: 'detail' }
  if (SUBSCRIPTION_TYPES.has(type)) return { kind: 'subscription' }
  if (type === 'no_show_suspension') return { kind: 'profile' }
  return { kind: 'detail' }
}

/**
 * GYM-407 — route ouverte au toucher d'un PUSH : le même écran qu'un toucher du même
 * événement dans l'écran Messages. Toujours une route : un type inconnu ouvre Messages.
 *
 * ⚠️ `data` est NON FIABLE (charge du push) : seul un `type` chaîne présent dans les tables
 * ci-dessous compte, et seul un `slot_id` uuid entre dans une route. Plus de /session/undefined.
 * ⚠️ Les clés sont les `data.type` RÉELLEMENT envoyés (`pushType` de _shared/notify.ts, sinon
 * le type de la ligne ; send-reminders, send-subscription-reminders, admin-* et
 * send-communication posent le leur). Ne renommer aucune valeur côté serveur : les binaires
 * en circulation lisent 'waitlist_promotion' et 'slot_cancelled'.
 * 'gym_communication' (send-communication) et 'admin_message' (admin-send-push) ouvrent
 * Messages par le cas par défaut. ⚠️ admin-send-push n'écrit aucune ligne dans la boîte :
 * son message n'y figure pas (avant GYM-407, son toucher n'ouvrait rien).
 * Corrigé côté serveur par GYM-408 : la ligne existe.
 * Contrairement à la boîte, le push ne charge pas l'heure du cours : la fiche s'ouvre même
 * pour un cours passé, elle sait l'afficher.
 */
export type PushRoute =
  | '/(tabs)/bookings'
  | '/(tabs)/profile'
  | '/(tabs)/schedule'
  | '/profile/subscription'
  | '/messages'
  | `/session/${string}`

const PUSH_SLOT_TYPES: ReadonlySet<string> = new Set([
  'waitlist_promotion', // notify-waitlist
  'reminder_24h',
  'reminder_2h',
  'session_updated_by_gym',
  'slot_series_updated', // slot-series-op (pushType de 'session_updated_by_gym')
])

const PUSH_BOOKINGS_TYPES: ReadonlySet<string> = new Set([
  'booking_confirmed',
  'booking_cancelled',
  'booking_reminder', // send-reminders : booking_id seul, aucun slot_id
])

const PUSH_SUBSCRIPTION_TYPES: ReadonlySet<string> = new Set([
  ...SUBSCRIPTION_TYPES,
  'subscription_ending', // send-subscription-reminders
])

const PUSH_PROFILE_TYPES: ReadonlySet<string> = new Set([
  'no_show_suspension',
  'noshow_penalty', // mark-attendance (pushType de 'no_show_suspension')
  'noshow_warning',
  'noshow_suspension_48h',
  'noshow_suspension_2w',
  'suspension_lifted', // admin-lift-suspension
])

export function pushRoute(data: unknown): PushRoute {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return '/messages'
  const { type, slot_id: slotId } = data as Record<string, unknown>
  if (typeof type !== 'string') return '/messages'
  // Set.has ne lit pas la chaîne de prototypes : 'toString' ou 'constructor' n'y sont pas.
  if (PUSH_SLOT_TYPES.has(type)) return isUuid(slotId) ? `/session/${slotId}` : '/(tabs)/bookings'
  if (PUSH_BOOKINGS_TYPES.has(type)) return '/(tabs)/bookings'
  if (type === 'slot_cancelled') return '/(tabs)/schedule'
  if (PUSH_SUBSCRIPTION_TYPES.has(type)) return '/profile/subscription'
  if (PUSH_PROFILE_TYPES.has(type)) return '/(tabs)/profile'
  return '/messages'
}
