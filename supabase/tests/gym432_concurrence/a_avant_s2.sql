-- GYM-432 lot 1 : session S2, annulation « avant » de B1 (séquence de cancel-booking v43, index.ts:79-181).
-- Une instruction par appel supabase-js, chacune validée séparément (COMMIT entre deux) ; valeurs lues gardées dans g_bk / g_el / g_cr
-- (tables temporaires de session). Fidèle à index.ts:94-96 (statut hors confirmed/waitlisted : on s'arrête sans écrire) et à
-- logic.ts:78-80 (remboursement seulement si lien de débit, confirmée, ni tardive (< 2 h) ni passée). Écriture ABSOLUE
-- credits_used = lu - 1 (setCreditUsed), lien remis à NULL sans condition (clearDebitedCredit), UPDATE du statut sans filtre (index.ts:177).
INSERT INTO g_log(e) VALUES ('S2 demarre');
COMMIT;
INSERT INTO g_log(e) SELECT 'S2 ' || pg_temp.g_sync(1.0);
COMMIT;
-- 1. lecture de la réservation (index.ts:79), statut confirmed ou waitlisted seulement
CREATE TEMP TABLE g_bk AS SELECT id, slot_id, status, debited_credit_id FROM public.bookings WHERE id = 'd4320000-0000-00c0-0002-000000000001' AND status IN ('confirmed', 'waitlisted');
COMMIT;
INSERT INTO g_log(e) SELECT 'S2 lu reservation: statut=' || status || ' lien_debit=' || (debited_credit_id IS NOT NULL)::text FROM g_bk;
COMMIT;
-- 2. lecture du créneau et décision d'éligibilité (index.ts:90-110, logic.ts:78-80)
CREATE TEMP TABLE g_el AS SELECT b.id, b.debited_credit_id FROM g_bk b JOIN public.time_slots s ON s.id = b.slot_id
  WHERE b.status = 'confirmed' AND b.debited_credit_id IS NOT NULL AND s.starts_at >= now() + interval '2 hours';
COMMIT;
-- traitement entre la lecture de la réservation et celle du lot (règles, branding) : 3 s
INSERT INTO g_log(e) VALUES ('S2 traitement (sommeil 3 s) avant lecture du lot');
SELECT pg_sleep(3);
COMMIT;
-- 3. lecture du lot débité (readCredit)
CREATE TEMP TABLE g_cr AS SELECT m.id, m.credits_used FROM public.member_credits m JOIN g_el e ON e.debited_credit_id = m.id AND m.id = 'd4320000-0000-00c0-0003-000000000001';
COMMIT;
INSERT INTO g_log(e) SELECT 'S2 lu credits_used=' || credits_used FROM g_cr;
COMMIT;
-- 4. écriture ABSOLUE du lot (setCreditUsed)
WITH u AS (UPDATE public.member_credits m SET credits_used = greatest(0, g.credits_used - 1), updated_at = now() FROM g_cr g WHERE m.id = g.id RETURNING m.credits_used)
INSERT INTO g_log(e) SELECT 'S2 ecrit credits_used=' || credits_used FROM u;
COMMIT;
-- 5. clearDebitedCredit : sans condition, une fois l'éligibilité acquise
UPDATE public.bookings SET debited_credit_id = NULL WHERE id IN (SELECT id FROM g_el);
COMMIT;
-- 6. passage en annulé (branche confirmée) : sans filtre sur le statut
UPDATE public.bookings SET status = 'cancelled', cancelled_at = now(), is_late_cancel = false WHERE id IN (SELECT id FROM g_bk WHERE status = 'confirmed');
INSERT INTO g_log(e) VALUES ('S2 statut ecrit: cancelled');
COMMIT;
