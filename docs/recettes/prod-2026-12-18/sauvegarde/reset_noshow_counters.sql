CREATE OR REPLACE FUNCTION public.reset_noshow_counters()
 RETURNS TABLE(member_id uuid, gym_id uuid, previous_count integer, last_absence_at timestamp with time zone, orphan_counter boolean)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH last_incident AS (
    SELECT b.member_id AS mid, MAX(s.starts_at) AS at
    FROM bookings b
    JOIN time_slots s ON s.id = b.slot_id
    WHERE b.status = 'no_show'
       OR b.is_late_cancel IS TRUE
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
        li.at IS NULL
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
$function$
