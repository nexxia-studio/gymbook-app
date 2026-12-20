-- GYM-430 lot 1 : un membre n'écrit plus dans bookings par l'API.
--
-- Les deux règles retirées laissaient un membre connecté :
--   « Créer ses propres réservations » (INSERT) : insérer une réservation `confirmed` pour
--     lui-même, sans crédit ni abonnement, sur un cours complet, suspendu, au-delà de son
--     plafond, et même sur un créneau d'une autre salle (seul le gym_id de la ligne était
--     contrôlé, pas celui du créneau) ;
--   « Annuler ses propres réservations » (UPDATE) : passer sa réservation en `cancelled`
--     sans la règle d'annulation tardive de cancel-booking.
--
-- Aucun parcours ne s'en servait (vérifié le 20/12/2026) : app mobile 1.2.5 et 1.2.6 et
-- dashboard ne font que lire bookings ; toutes les écritures passent par les fonctions
-- serveur (create-booking, cancel-booking, confirm-waitlist, mark-attendance), en
-- service_role, et par des RPC SECURITY DEFINER réservées à service_role.
--
-- Restent sur bookings : « Voir ses propres réservations » (SELECT) et la règle gérant
-- « Gym admins voient toutes les réservations » (ALL, ticket séparé).
-- Hors de cette migration : réduction des droits de table de anon et authenticated (lot 2).
--
-- Retour arrière : nouvelle migration qui recrée les deux règles à l'identique
-- (définitions dans 00000000000000_baseline_prod.sql).
-- Banc : supabase/tests/gym430_reservations_api.sql.

-- Sans IF EXISTS, volontairement : un nom qui aurait dérivé ferait échouer la migration
-- au lieu de la laisser réussir sans rien retirer.
DROP POLICY "Créer ses propres réservations" ON public.bookings;
DROP POLICY "Annuler ses propres réservations" ON public.bookings;
