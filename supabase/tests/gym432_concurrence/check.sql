-- GYM-432 lot 1 : relevé en LECTURE SEULE du harnais de concurrence (une ligne JSON).
--  fx : lignes de fixture restantes (doit valoir 0 après clean.sql : échec sinon)
--  r2 : empreintes des lots de r2 HORS fixture (credits_used) et de ses réservations HORS fixture (compte + statuts). Aucun UUID affiché.
--  etat : état des fixtures (lot, B1, B2, créneaux), lu après chaque scénario. b*_rembourse lit credit_refunded_at par to_jsonb(b) : indépendant du schéma (colonne absente = faux).
SELECT jsonb_build_object(
  'cible', jsonb_build_object('db', current_database(),
    'salle', (SELECT count(*) FROM public.nexxia_gyms WHERE id = 'a0000000-0000-0000-0000-0000000005ba'),
    'r2', (SELECT count(*) FROM public.profiles WHERE id = 'c1000000-0000-0000-0000-000000000003'),
    'activites', (SELECT count(*) FROM public.activities WHERE gym_id = 'a0000000-0000-0000-0000-0000000005ba'
                   AND id IN ('adb6b609-cd2c-405c-bb91-728e05b6a919', '2372024c-34d1-431b-8a48-66162dbd7653'))),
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
    'nb_reservations', (SELECT count(*) FROM public.bookings WHERE member_id = 'c1000000-0000-0000-0000-000000000003' AND id NOT IN ('d4320000-0000-00c0-0002-000000000001','d4320000-0000-00c0-0002-000000000002') AND slot_id NOT IN ('d4320000-0000-00c0-0001-000000000001','d4320000-0000-00c0-0001-000000000002')),
    'fp_reservations', (SELECT md5(coalesce(string_agg(id::text || ':' || status || ':' || coalesce(debited_credit_id::text, '-'), ',' ORDER BY id), ''))
                  FROM public.bookings WHERE member_id = 'c1000000-0000-0000-0000-000000000003' AND id NOT IN ('d4320000-0000-00c0-0002-000000000001','d4320000-0000-00c0-0002-000000000002') AND slot_id NOT IN ('d4320000-0000-00c0-0001-000000000001','d4320000-0000-00c0-0001-000000000002'))),
  'etat', jsonb_build_object(
    'lot_used',  (SELECT credits_used FROM public.member_credits WHERE id = 'd4320000-0000-00c0-0003-000000000001'),
    'b1_status', (SELECT status FROM public.bookings WHERE id = 'd4320000-0000-00c0-0002-000000000001'),
    'b1_rembourse', (SELECT (to_jsonb(b)->>'credit_refunded_at') IS NOT NULL FROM public.bookings b WHERE b.id = 'd4320000-0000-00c0-0002-000000000001'),
    'b2_rembourse', (SELECT (to_jsonb(b)->>'credit_refunded_at') IS NOT NULL FROM public.bookings b WHERE b.id = 'd4320000-0000-00c0-0002-000000000002'),
    'b1_lien',   (SELECT (debited_credit_id = 'd4320000-0000-00c0-0003-000000000001') FROM public.bookings WHERE id = 'd4320000-0000-00c0-0002-000000000001'),
    'b2_status', (SELECT status FROM public.bookings WHERE id = 'd4320000-0000-00c0-0002-000000000002'),
    'b2_lien',   (SELECT (debited_credit_id = 'd4320000-0000-00c0-0003-000000000001') FROM public.bookings WHERE id = 'd4320000-0000-00c0-0002-000000000002'),
    's1_status', (SELECT status FROM public.time_slots WHERE id = 'd4320000-0000-00c0-0001-000000000001'),
    's2_status', (SELECT status FROM public.time_slots WHERE id = 'd4320000-0000-00c0-0001-000000000002')),
  'registre_max', (SELECT max(version) FROM supabase_migrations.schema_migrations)
) AS releve;
