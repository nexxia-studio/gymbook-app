# Spec — GYM-408, le message du gérant entre dans la boîte de réception

**Créée le** : 04/12/2026 · **Statut** : en revue (PR vers `develop`) · **Lié** : GYM-407 (toucher des push, app 1.2.4)

## Objectif
Le message qu'un gérant envoie à un membre depuis le dashboard doit exister dans l'écran Messages de l'app, avec ou sans notification sur le téléphone, et le gérant doit savoir honnêtement ce qui est parti.

## Règle
La boîte de réception est la vérité. La ligne `communication` s'écrit toujours ; le push (`data.type = 'admin_message'`) est un bonus dont le sort est rendu au gérant.

## Hors périmètre
- Rôle `gym_admin` valable dans toutes les salles (gérant inscrit membre ailleurs puis salle active changée) : défaut antérieur, ticket dédié.
- Limite de fréquence et double clic : ticket dédié.
- Aucune migration : `notifications_type_check` accepte déjà `communication` (staging et prod, vérifié par le cockpit le 04/12).

## Critères d'acceptation
- [x] Ligne `communication` écrite dans tous les cas où l'appel est autorisé ; push `admin_message`.
- [x] Réponse `{ ok: true, push_sent, push_refus }`, ou 500 `INBOX_WRITE_FAILED` si la ligne n'est pas écrite. Plus de `NO_PUSH_TOKEN`.
- [x] `notifier` n'est appelé qu'après identité (JWT), rôle et `member_gyms` ; salle de la ligne = salle de l'appelant.
- [x] Titre ≤ 150, corps ≤ 1000, chaînes non vides, sinon 400.
- [x] Dashboard : le bouton ouvre une modale « Message à {{prénom}} » (`ConfirmModal` existante). Zone de texte vide au départ et obligatoire, espaces de bordure rognés, 1000 caractères max avec compteur, « Envoyer » désactivé tant que le texte est vide et pendant l'envoi, Annuler et Échap bloqués pendant l'envoi, ligne « Il le retrouvera dans l'écran Messages de l'app, même sans notifications. ». Titre = nom de la salle, corps = texte saisi. En cas d'échec, la modale reste ouverte avec le texte.
- [x] Dashboard : quatre textes de succès selon le sort du push ; toute issue `ok` est journalisée ; `INBOX_WRITE_FAILED` reste une erreur et dit que le push a pu partir.

## Plan
1. `[security]` `_shared/notify.ts` : type `communication`, `IssueNotification.push_refus` (aucun appelant existant ne le lit). Banc `notify_test.ts`.
2. `[security]` `admin-send-push` : cœur `handler.ts` testé par `handler_test.ts`, `index.ts` en câblage. Écriture en service_role pour un membre désigné par le client : `member_gyms` reste la seule barrière, AVANT `notifier`.
3. Dashboard : `lib/adminPush.ts`, `useGymAdminActions.ts`, `Members.tsx`, locales, `edgeErrors.ts`. Banc `npm run test:admin-push`.

## Scénarios utilisateur (joués par /qa, staging uniquement)
Après fusion et déploiement de `admin-send-push` sur le staging. Jamais la production.
0. **Modale.** Ouvrir « Message » sur un membre : titre au prénom, zone vide, « Envoyer » grisé ; espaces seuls : toujours grisé ; coller plus de 1000 caractères : coupé à 1000, compteur à 1000/1000 ; double clic sur « Envoyer » : un seul message reçu.
1. **Membre avec jeton.** Le gérant envoie un message. Attendu : toast « Message envoyé. », push reçu, ligne `communication` visible dans Messages (app 1.2.4) ; toucher le push ouvre Messages.
2. **Membre sans jeton.** Attendu : toast « Message envoyé dans l'app. Ce membre n'a pas activé les notifications : il le verra à sa prochaine ouverture. », la ligne existe et s'affiche à l'ouverture de l'app.
3. **Salle de staging avec notifications coupées par l'offre.** Attendu : toast « Message envoyé dans l'app. Ton offre n'inclut pas les notifications sur téléphone. », aucun push, la ligne existe.
4. **Membre d'une autre salle** (appel forgé). Attendu : 403 `MEMBER_NOT_IN_GYM`, aucune ligne écrite.

## Données et sécurité
- Table écrite : `public.notifications` (service_role, aucune règle INSERT côté client). Aucune nouvelle colonne.
- Audit security-auditor : passe 1 le 04/12 (bornes de longueur ajoutées) ; passe 2 après correctifs.
