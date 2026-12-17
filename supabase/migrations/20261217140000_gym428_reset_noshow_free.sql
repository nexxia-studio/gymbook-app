-- GYM-428 : reset_noshow_counters ignore les cours gratuits.
--
-- Objet : last_incident (date du dernier no_show ou de la dernière annulation tardive, qui ancre
--   la remise à zéro du compteur) exclut les réservations dont l'activité est gratuite
--   (activities.is_free, jointure filtrée sur la salle du créneau ; activité absente ou d'une
--   autre salle = payante). Sinon un no-show gratuit, qui ne compte plus (mark_attendance_atomic,
--   20261217130000), repousserait quand même la remise à zéro.
-- Décision cockpit : un no-show sur un cours gratuit n'entraîne aucune pénalité.
-- Attention aux parenthèses : (no_show OR is_late_cancel) AND NOT is_free, sinon le filtre ne
--   porterait que sur la 2e condition.
-- Référence : eligible et updated repris à l'identique de 20260806090500_gym218_reset_counts_late_cancels.sql
--   (non revérifiés contre le déployé à la rédaction : à comparer avant application). Seul last_incident change.
-- Signature, RETURNS TABLE et attributs inchangés (CREATE OR REPLACE) ; le COMMENT ON FUNCTION
--   est rejoué en entier (texte déployé mis à jour : incident payant seulement, orphan_counter,
--   phrase GYM-428) ; le job pg_cron 'reset-noshow-counters' survit. ACL rejouées comme GYM-175.

CREATE OR REPLACE FUNCTION public.reset_noshow_counters()
RETURNS TABLE(
  member_id       uuid,
  gym_id          uuid,
  previous_count  integer,
  last_absence_at timestamptz,
  orphan_counter  boolean
)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH last_incident AS (
    -- Date du DERNIER incident ayant bloqué une place, par membre. Deux sources, une
    -- seule horloge (time_slots.starts_at) :
    --   · absence constatée      → bookings.status = 'no_show'
    --   · annulation tardive     → bookings.is_late_cancel (statut 'cancelled')
    -- Toute incrémentation de noshow_count passe par l'une des deux.
    -- GYM-428 : les incidents sur un cours gratuit n'en sont pas (aucune pénalité) : ils
    -- n'ancrent pas la remise à zéro. Activité absente ou d'une autre salle = payante.
    SELECT b.member_id AS mid, MAX(s.starts_at) AS at
    FROM bookings b
    JOIN time_slots s ON s.id = b.slot_id
    LEFT JOIN activities a ON a.id = s.activity_id AND a.gym_id = s.gym_id
    WHERE (b.status = 'no_show'
        OR b.is_late_cancel IS TRUE)
      AND NOT COALESCE(a.is_free, false)
    GROUP BY b.member_id
  ), eligible AS (
    SELECT p.id,
           p.gym_id,
           p.noshow_count,
           li.at AS last_absence_at,
           (li.at IS NULL) AS orphan
    FROM profiles p
    LEFT JOIN last_incident li ON li.mid = p.id
    WHERE p.noshow_count > 0
      AND (p.suspended_until IS NULL OR p.suspended_until <= now())
      AND (
        -- Compteur sans aucun incident constatable : rien à « oublier », on remet à zéro
        -- et on le signale (orphan_counter). Ne couvre plus les annulations tardives,
        -- qui ont désormais un ancrage.
        li.at IS NULL
        -- Sinon : délai écoulé depuis le dernier incident, lu sur SA salle.
        OR li.at < now() - make_interval(days => COALESCE(
             (SELECT nr.reset_after_days FROM noshow_rules nr WHERE nr.gym_id = p.gym_id),
             90
           ))
      )
  ), updated AS (
    UPDATE profiles p
    SET noshow_count = 0,
        updated_at   = now()
    FROM eligible e
    WHERE p.id = e.id
    RETURNING p.id
  )
  SELECT e.id, e.gym_id, e.noshow_count, e.last_absence_at, e.orphan
  FROM eligible e
  JOIN updated u ON u.id = e.id;
$$;

COMMENT ON FUNCTION public.reset_noshow_counters() IS
  'GYM-175 / GYM-218 — Remet profiles.noshow_count à 0 pour les membres dont le DERNIER '
  'INCIDENT remonte à plus de noshow_rules.reset_after_days jours (repli 90). Un incident '
  'est une absence constatée (booking ''no_show'') OU une annulation tardive '
  '(bookings.is_late_cancel) SUR UNE ACTIVITÉ PAYANTE : les deux bloquent une place, les deux pèsent aussi '
  'longtemps. L''ancrage porte sur time_slots.starts_at, jamais sur la pénalité : une '
  'absence ne produit pas toujours de pénalité selon les seuils de la salle. Le '
  'discriminant est is_late_cancel et NON le type de pénalité : depuis GYM-218 les deux '
  'moteurs émettent les mêmes types. Un compteur > 0 sans aucun incident payant constatable est '
  'remis à zéro et signalé (orphan_counter = aucun incident payant constatable, ce qui n''est plus '
  'forcément une incohérence de données). N''efface '
  'JAMAIS les lignes de penalties et ÉPARGNE les membres dont la suspension court encore. '
  'Idempotente. Planifiée une fois par jour (job pg_cron ''reset-noshow-counters''). '
  'GYM-428 : les incidents sur un cours gratuit (activities.is_free, lu au moment du calcul) '
  'n''ancrent pas la remise à zéro.';


REVOKE ALL ON FUNCTION public.reset_noshow_counters() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reset_noshow_counters() FROM anon;
REVOKE ALL ON FUNCTION public.reset_noshow_counters() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.reset_noshow_counters() TO service_role;
