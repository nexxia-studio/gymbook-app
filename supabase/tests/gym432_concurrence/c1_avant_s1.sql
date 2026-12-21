-- GYM-432 lot 1 : session S1, annulation « avant » de B1 (séquence de cancel-booking v43, index.ts:79-181).
-- Une instruction par appel supabase-js, chacune validée séparément (COMMIT entre deux) ; valeurs lues gardées dans g_bk / g_cr
-- (tables temporaires de session). Écriture ABSOLUE credits_used = lu - 1 (setCreditUsed), lien de débit remis à NULL sans condition
-- (clearDebitedCredit), UPDATE du statut sans filtre sur status (index.ts:177).
SELECT pg_advisory_lock(43200001);   -- marqueur : S2 se cale dessus
INSERT INTO g_log(e) VALUES ('S1 debut');
COMMIT;
-- 1. lecture de la réservation (index.ts:79)
CREATE TEMP TABLE g_bk AS SELECT id, status, debited_credit_id FROM public.bookings WHERE id = 'd4320000-0000-00c0-0002-000000000001';
COMMIT;
INSERT INTO g_log(e) SELECT 'S1 lu reservation: statut=' || status || ' lien_debit=' || (debited_credit_id IS NOT NULL)::text FROM g_bk;
COMMIT;
-- traitement entre la lecture de la réservation et celle du lot (créneau, règles, branding) : 3 s
INSERT INTO g_log(e) VALUES ('S1 traitement (sommeil 3 s) avant lecture du lot');
SELECT pg_sleep(3);
COMMIT;
-- 2. lecture du lot débité (readCredit), seulement si la réservation lue porte un lien (runCreditRefund)
CREATE TEMP TABLE g_cr AS SELECT m.id, m.credits_used FROM public.member_credits m JOIN g_bk b ON b.debited_credit_id = m.id;
COMMIT;
INSERT INTO g_log(e) SELECT 'S1 lu credits_used=' || credits_used FROM g_cr;
COMMIT;
-- 3. écriture ABSOLUE du lot (setCreditUsed)
WITH u AS (UPDATE public.member_credits m SET credits_used = greatest(0, g.credits_used - 1), updated_at = now() FROM g_cr g WHERE m.id = g.id RETURNING m.credits_used)
INSERT INTO g_log(e) SELECT 'S1 ecrit credits_used=' || credits_used FROM u;
COMMIT;
-- 4. clearDebitedCredit : sans condition
UPDATE public.bookings SET debited_credit_id = NULL WHERE id = 'd4320000-0000-00c0-0002-000000000001';
COMMIT;
-- 5. passage en annulé : sans filtre sur le statut
UPDATE public.bookings SET status = 'cancelled', cancelled_at = now(), is_late_cancel = false WHERE id = 'd4320000-0000-00c0-0002-000000000001';
INSERT INTO g_log(e) VALUES ('S1 statut ecrit: cancelled');
COMMIT;
