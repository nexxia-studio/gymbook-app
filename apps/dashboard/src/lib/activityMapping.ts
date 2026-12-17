import type { ActivityItem, ActivityFormData } from '../types/activity'

// Extrait de useActivities (GYM-428) pour être testable sans client Supabase.
export function mapActivityRow(row: Record<string, unknown>): ActivityItem {
  return {
    id: row.id as string,
    name: row.name as string,
    slug: row.slug as string,
    description: (row.description as string) ?? '',
    durationMin: row.duration_min as number,
    defaultCapacity: row.default_capacity as number,
    level: (row.default_level as string) ?? 'all',
    icon: (row.icon as string) ?? 'Dumbbell',
    color: (row.color as string) ?? '#4ECDC4',
    requiresMedicalCheck: (row.requires_medical_check as boolean) ?? false,
    // GYM-229 — repli sur `true` : une activité lue avant l'application de la migration
    // (ou par un build antérieur) doit se comporter comme avant, coach obligatoire.
    requiresCoach: (row.requires_coach as boolean) ?? true,
    hiddenInPlanning: (row.hidden_in_planning as boolean) ?? false,
    // GYM-231 — repli sur 0 : une activité lue avant la migration reste à capacité DURE.
    // Replier sur autre chose ouvrirait un dépassement que personne n'a paramétré.
    maxOverbook: (row.max_overbook as number) ?? 0,
    // GYM-215 — `null` reste `null` : le mobile lit cette absence et affiche son repli
    // aux initiales (`ActivityImage`). Une chaîne vide y passerait pour une URL.
    imageUrl: (row.image_url as string | null) ?? null,
    active: (row.active as boolean) ?? true,
    // GYM-428 — repli sur payant : une ligne lue avant la migration ne devient jamais gratuite.
    isFree: (row.is_free as boolean) ?? false,
  }
}

/** Colonnes écrites par le formulaire (création et mise à jour). */
export function activityWritePayload(data: ActivityFormData) {
  return {
    name: data.name,
    slug: data.slug,
    description: data.description,
    duration_min: data.durationMin,
    default_capacity: data.defaultCapacity,
    default_level: data.level,
    icon: data.icon,
    color: data.color,
    requires_medical_check: data.requiresMedicalCheck,
    requires_coach: data.requiresCoach,
    hidden_in_planning: data.hiddenInPlanning,
    max_overbook: data.maxOverbook,
    is_free: data.isFree,
  }
}
