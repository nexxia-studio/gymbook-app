-- GYM-428 — Une activité peut être marquée « gratuite » (cours gratuit, 0 crédit).
--
-- Objet : ajouter activities.is_free. Le caractère gratuit est porté par l'ACTIVITÉ et lu
-- côté serveur (jamais envoyé par le client, jamais copié sur la réservation). Cette
-- migration n'ajoute que la colonne ; les RPC de réservation, de promotion et de pointage
-- la lisent dans les migrations suivantes du lot.
--
-- DEFAULT false + NOT NULL : le comportement actuel est préservé pour toutes les activités
-- existantes et futures, sans backfill. Aucune donnée écrite.
--
-- Aucun GRANT ajouté : `activities` porte des droits au niveau table, l'écriture reste
-- bornée par la policy « Gym admins gèrent les activités » (gym_id = get_my_gym_id() AND
-- is_gym_admin()). Un membre ne peut donc pas passer is_free à true (cf. banc
-- supabase/tests/gym428_cours_gratuit.sql, section 1).
--
-- Réversible par une migration de retrait : ALTER TABLE public.activities DROP COLUMN is_free;
-- (à n'écrire qu'après retrait des lectures dans les RPC et les fonctions Edge).

ALTER TABLE public.activities
  ADD COLUMN IF NOT EXISTS is_free boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.activities.is_free IS
  'GYM-428 — true = cours gratuit : les créneaux se réservent sans abonnement ni crédit, aucun
   crédit débité, aucune pénalité de no-show ni d''annulation tardive, ouvert aux membres
   suspendus, hors plafond de réservations à venir. Lu côté serveur sur l''activité du créneau,
   jamais fourni par le client. false par défaut : comportement historique.';
