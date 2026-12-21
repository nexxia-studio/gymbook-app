-- GYM-432 lot 1 : relevé en LECTURE SEULE du harnais de concurrence (une ligne JSON).
--  fx : lignes de fixture restantes (doit valoir 0 après clean.sql : échec sinon)
--  r2 : empreintes des lots de r2 HORS fixture (credits_used) et de ses réservations HORS fixture (compte + statuts). Aucun UUID affiché.
--  sessions : verrous 43200000/43200001 tenus par une autre session, requêtes du harnais encore actives (pg_stat_activity, repère en tête de requête)
--  etat : état des fixtures (lot, B1, B2, créneaux), lu après chaque scénario. b*_rembourse lit credit_refunded_at par to_jsonb(b) : indépendant du schéma (colonne absente = faux).
SELECT jsonb_build_object(
  'cible', jsonb_build_object('db', current_database(),
    'salle', (SELECT count(*) FROM public.nexxia_gyms WHERE id = 'a0000000-0000-0000-0000-0000000005ba'),
    'r2', (SELECT count(*) FROM public.profiles WHERE id = 'c1000000-0000-0000-0000-000000000003'),
    'activites', (SELECT count(*) FROM public.activities WHERE gym_id = 'a0000000-0000-0000-0000-0000000005ba'
                   AND id IN ('adb6b609-cd2c-405c-bb91-728e05b6a919', '2372024c-34d1-431b-8a48-66162dbd7653'))),
  'sessions', jsonb_build_object(
    -- une AUTRE session serveur qui tient le marqueur (43200001) ou le verrou de nettoyage (43200000), ou exécute une requête du harnais
    'verrous',  (SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND classid = 0 AND objid IN (43200000, 43200001) AND pid <> pg_backend_pid()),
    'requetes', (SELECT count(*) FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND state <> 'idle' AND query LIKE '%d4320000-0000-00c0%')),
  'fx', jsonb_build_object(
    'bookings_id',   (SELECT count(*) FROM public.bookings WHERE id IN ('d4320000-0000-00c0-0002-000000000001','d4320000-0000-00c0-0002-000000000002')),
    'bookings_slot', (SELECT count(*) FROM public.bookings WHERE slot_id IN ('d4320000-0000-00c0-0001-000000000001','d4320000-0000-00c0-0001-000000000002')),
    'time_slots',    (SELECT count(*) FROM public.time_slots WHERE id IN ('d4320000-0000-00c0-0001-000000000001','d4320000-0000-00c0-0001-000000000002')),
    'member_credits',(SELECT count(*) FROM public.member_credits WHERE id = 'd4320000-0000-00c0-0003-000000000001'),
    'penalties',     (SELECT count(*) FROM public.penalties WHERE booking_id IN ('d4320000-0000-00c0-0002-000000000001','d4320000-0000-00c0-0002-000000000002'))),
  'r2', jsonb_build_object(
    'nb_lots', (SELECT count(*) FROM public.member_credits WHERE member_id = 'c1000000-0000-0000-0000-000000000003' AND id <> 'd4320000-0000-00c0-0003-000000000001'),
    'fp_lots', (SELECT md5(coalesce(string_agg(id::text || ':' || credits_used || ':' || credits_total, ',' ORDER BY id), ''))
                  FROM public.member_credits WHERE member_id = 'c1000000-0000-0000-0000-000000000003' AND id <> 'd4320000-0000-00c0-0003-000000000001'),
    'fp_profil', (SELECT md5(coalesce(noshow_count::text, '-') || ':' || coalesce(suspended_until::text, '-')) FROM public.profiles WHERE id = 'c1000000-0000-0000-0000-000000000003'),
    'nb_penalties', (SELECT count(*) FROM public.penalties WHERE member_id = 'c1000000-0000-0000-0000-000000000003' AND (booking_id IS NULL OR booking_id NOT IN ('d4320000-0000-00c0-0002-000000000001','d4320000-0000-00c0-0002-000000000002'))),
    'nb_reservations', (SELECT count(*) FROM public.bookings WHERE member_id = 'c1000000-0000-0000-0000-000000000003' AND id NOT IN ('d4320000-0000-00c0-0002-000000000001','d4320000-0000-00c0-0002-000000000002') AND slot_id NOT IN ('d4320000-0000-00c0-0001-000000000001','d4320000-0000-00c0-0001-000000000002')),
    'fp_reservations', (SELECT md5(coalesce(string_agg(id::text || ':' || status || ':' || coalesce(debited_credit_id::text, '-'), ',' ORDER BY id), ''))
                  FROM public.bookings WHERE member_id = 'c1000000-0000-0000-0000-000000000003' AND id NOT IN ('d4320000-0000-00c0-0002-000000000001','d4320000-0000-00c0-0002-000000000002') AND slot_id NOT IN ('d4320000-0000-00c0-0001-000000000001','d4320000-0000-00c0-0001-000000000002'))),
  'etat', jsonb_build_object(
    'late_cancel_hours', (SELECT coalesce((SELECT late_cancel_hours FROM public.noshow_rules WHERE gym_id = 'a0000000-0000-0000-0000-0000000005ba'), 2)),
    'lot_used',  (SELECT credits_used FROM public.member_credits WHERE id = 'd4320000-0000-00c0-0003-000000000001'),
    'b1_status', (SELECT status FROM public.bookings WHERE id = 'd4320000-0000-00c0-0002-000000000001'),
    'b1_rembourse', (SELECT (to_jsonb(b)->>'credit_refunded_at') IS NOT NULL FROM public.bookings b WHERE b.id = 'd4320000-0000-00c0-0002-000000000001'),
    'b2_rembourse', (SELECT (to_jsonb(b)->>'credit_refunded_at') IS NOT NULL FROM public.bookings b WHERE b.id = 'd4320000-0000-00c0-0002-000000000002'),
    'b1_ligne',  (SELECT jsonb_build_object('status', b.status, 'cancelled_at_set', b.cancelled_at IS NOT NULL, 'cancel_reason', b.cancel_reason,
                    'is_late_cancel', b.is_late_cancel, 'rembourse', (to_jsonb(b)->>'credit_refunded_at') IS NOT NULL,
                    'lien', b.debited_credit_id = 'd4320000-0000-00c0-0003-000000000001')
                  FROM public.bookings b WHERE b.id = 'd4320000-0000-00c0-0002-000000000001'),
    'b1_lien',   (SELECT (debited_credit_id = 'd4320000-0000-00c0-0003-000000000001') FROM public.bookings WHERE id = 'd4320000-0000-00c0-0002-000000000001'),
    'b2_status', (SELECT status FROM public.bookings WHERE id = 'd4320000-0000-00c0-0002-000000000002'),
    'b2_lien',   (SELECT (debited_credit_id = 'd4320000-0000-00c0-0003-000000000001') FROM public.bookings WHERE id = 'd4320000-0000-00c0-0002-000000000002'),
    's1_status', (SELECT status FROM public.time_slots WHERE id = 'd4320000-0000-00c0-0001-000000000001'),
    's2_status', (SELECT status FROM public.time_slots WHERE id = 'd4320000-0000-00c0-0001-000000000002')),
  'registre_max', (SELECT max(version) FROM supabase_migrations.schema_migrations)
) AS releve;
