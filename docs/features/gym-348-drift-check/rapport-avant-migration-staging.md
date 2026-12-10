# Contrôle de dérive prod ↔ staging ↔ dépôt

**62 dérive(s) non listée(s)**, 2 exception(s) assumée(s).

## Dérives

### policies

- **storage.objects.Avatar owner delete** (prod seulement) : {"check": null, "cmd": "DELETE", "permissive": "PERMISSIVE", "roles": ["authenticated"], "using": "((bucket_id = 'avatars'::text) AND ((auth.uid())::text = (storage.foldername(name))[1]))"}
- **storage.objects.Avatar owner update** (prod seulement) : {"check": null, "cmd": "UPDATE", "permissive": "PERMISSIVE", "roles": ["authenticated"], "using": "((bucket_id = 'avatars'::text) AND ((auth.uid())::text = (storage.foldername(name))[1]))"}
- **storage.objects.Avatar owner upload** (prod seulement) : {"check": "((bucket_id = 'avatars'::text) AND ((auth.uid())::text = (storage.foldername(name))[1]))", "cmd": "INSERT", "permissive": "PERMISSIVE", "roles": ["authenticated"], "using": null}
- **storage.objects.Avatar public read** (prod seulement) : {"check": null, "cmd": "SELECT", "permissive": "PERMISSIVE", "roles": ["public"], "using": "(bucket_id = 'avatars'::text)"}
- **storage.objects.gym_admin_ecrit_ses_assets** (staging seulement) : {"check": "((bucket_id = 'gym-assets'::text) AND ((storage.foldername(name))[1] = ( SELECT (p.gym_id)::text AS gym_id\n   FROM profiles p\n  WHERE ((p.id = auth.uid()) AND (p.role = 'gym_admin'::text) AND (p.deleted_at I…
- **storage.objects.gym_admin_remplace_ses_assets** (staging seulement) : {"check": null, "cmd": "UPDATE", "permissive": "PERMISSIVE", "roles": ["authenticated"], "using": "((bucket_id = 'gym-assets'::text) AND ((storage.foldername(name))[1] = ( SELECT (p.gym_id)::text AS gym_id\n   FROM profi…
- **storage.objects.gym_admin_supprime_ses_assets** (staging seulement) : {"check": null, "cmd": "DELETE", "permissive": "PERMISSIVE", "roles": ["authenticated"], "using": "((bucket_id = 'gym-assets'::text) AND ((storage.foldername(name))[1] = ( SELECT (p.gym_id)::text AS gym_id\n   FROM profi…
- **storage.objects.lecture_publique_gym_assets** (staging seulement) : {"check": null, "cmd": "SELECT", "permissive": "PERMISSIVE", "roles": ["anon", "authenticated"], "using": "(bucket_id = 'gym-assets'::text)"}

### contraintes

- **nexxia_gyms.nexxia_gyms_booking_horizon_check** (staging seulement) : "CHECK (((booking_horizon_days >= 1) AND (booking_horizon_days <= 366)))"
- **nexxia_subscriptions.nexxia_subscriptions_plan_check** (différent) : prod="CHECK ((plan = ANY (ARRAY['free'::text, 'starter'::text, 'pro'::text, 'premium'::text])))" staging="CHECK ((plan = ANY (ARRAY['free'::text, 'starter'::text, 'pro'::text, 'pro_plus'::text])))"

### fonctions

- **public_gym_schedule(text,timestamp with time zone,timestamp with time zone)** (différent)

  champs : acl
    acl prod : ['=X', 'anon=X', 'authenticated=X', 'postgres=X', 'service_role=X']
    acl staging : ['anon=X', 'authenticated=X', 'postgres=X', 'service_role=X']


### droits_tables

- **member_gyms → anon** (prod seulement) : ["DELETE", "INSERT", "MAINTAIN", "REFERENCES", "SELECT", "TRIGGER", "TRUNCATE", "UPDATE"]
- **member_gyms → authenticated** (différent) : prod=["DELETE", "INSERT", "MAINTAIN", "REFERENCES", "SELECT", "TRIGGER", "TRUNCATE", "UPDATE"] staging=["SELECT"]
- **oauth_states → anon** (staging seulement) : ["DELETE", "INSERT", "MAINTAIN", "REFERENCES", "SELECT", "TRIGGER", "TRUNCATE", "UPDATE"]
- **oauth_states → authenticated** (staging seulement) : ["DELETE", "INSERT", "MAINTAIN", "REFERENCES", "SELECT", "TRIGGER", "TRUNCATE", "UPDATE"]
- **rate_limits → anon** (staging seulement) : ["DELETE", "INSERT", "MAINTAIN", "REFERENCES", "SELECT", "TRIGGER", "TRUNCATE", "UPDATE"]
- **rate_limits → authenticated** (staging seulement) : ["DELETE", "INSERT", "MAINTAIN", "REFERENCES", "SELECT", "TRIGGER", "TRUNCATE", "UPDATE"]

### buckets

- **avatars** (prod seulement) : {"public": true, "taille_max": null, "types": null}
- **gym-assets** (différent) : taille_max : prod=null staging=2097152; types : prod=null staging=["image/jpeg", "image/png", "image/svg+xml", "image/webp"]

### edge

- **prod : admin-book-member : _shared/active-subscription.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/active-subscription.ts
  +++ dépôt/_shared/active-subscription.ts
  @@ -76,4 +76,9 @@
    * attendre son terme pour se réabonner (`notExpiredFilter` libère la ligne au terme).
  + *
  + * ⚠️ 'paused' Y FIGURE (GYM-190), et N'ENTRE PAS dans `ACCESS_SUBSCRIPTION_STATUSES` : un
  + * abonnement gelé n'ouvre aucun droit, mais il reprendra ses prélèvements. Laisser acheter
  + * un second abonnement pendant le gel, c'est deux prélèvements à la reprise. Même logique
  + * que 'suspended' : pas d'accès, mais l'achat est bloqué.
    */
  -export const PURCHASE_BLOCKING_STATUSES = ['active', 'canceling', 'past_due', 'suspended']
  +export const PURCHASE_BLOCKING_STATUSES = ['active', 'canceling', 'past_due', 'suspended', 'paused']
   
  ```

- **prod : admin-book-member : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```

- **prod : admin-stop-subscription : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -44,2 +44,3 @@
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -84,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -155,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -173,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  +    issue.push_refus = 'error'
       deps.journal('push en erreur', { ...repere, erreur: (e as Error).name })
  @@ -210,3 +224,6 @@
       async lireJeton(memberId) {
  -      const { data } = await admin.from('profiles').select('push_token').eq('id', memberId).maybeSingle()
  +      const { data, error } = await admin.from('profiles').select('push_token').eq('id', memberId).maybeSingle()
  +      // GYM-408 — une lecture en panne n'est pas « aucun jeton » : elle lève, et l'issue
  +      // porte `push_refus = 'error'` au lieu de 'no_token' (le push reste écarté).
  … (2 lignes de plus)
  ```

- **prod : cancel-booking : _shared/gym-branding.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/gym-branding.ts
  +++ dépôt/_shared/gym-branding.ts
  @@ -88,2 +88,37 @@
   
  +/**
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * L'IDENTITÉ VINIZ — le PRODUIT, pas un tenant
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * 🔴 DÉPLACÉE ICI DEPUIS `auth-email-hook` (GYM-250), à l'identique. Elle y était seule
  + * parce qu'un seul courrier s'adressait au gérant ; les relances d'essai sont le second.
  + * Deux exemplaires auraient divergé au premier changement de logo — c'est le motif de
  + * `_shared/active-subscription.ts` et de `booking-guards.ts`, appliqué à la marque.
  + *
  + * La règle « pas de données de salle en dur » vise les données de TENANT, qui varient et se
  + * règlent au cockpit. Viniz n'est pas un tenant : c'est le produit. Son nom et ses couleurs
  + * sont de l'infrastructure, au même titre que LINKS_BASE ou le domaine d'envoi vérifié.
  + *
  + * ⚠️ `slug` VIDE EST VOULU : aucun Universal Link MEMBRE n'a de sens dans un courrier
  + * adressé au gérant. Ces emails passent par `ctaUrl` (une URL absolue du dashboard),
  + * jamais par `ctaPath` — et `emailShell` masque le bouton si l'URL manque.
  + *
  + * ⚠️ FOND TRANSPARENT, ET C'EST STRUCTUREL : le fond de l'en-tête vient de
  + * `secondaryColor` (#17102E), pas du fichier. Un PNG opaque peindrait un rectangle
  + * par-dessus.
  + */
  +export const VINIZ_WORDMARK_PNG = 'https://links.viniz.app/brand/viniz-wordmark-lime@2x.png'
  +
  +/** Couleur de FOND du bouton des emails Viniz. Va de pair avec `VINIZ_CTA_FG`. */
  +export const VINIZ_CTA_BG = '#4827B4'
  +/** Couleur du LIBELLÉ du bouton des emails Viniz. */
  +export const VINIZ_CTA_FG = '#C8FF3D'
  +
  +/**
  + * Adresse du dashboard, pour les boutons des courriers adressés au gérant.
  + * Même variable qu'`auth-email-hook` et `admin-create-member` — on reprend la convention
  + * plutôt que d'en inventer une troisième.
  + */
  +export const DASHBOARD_URL = (Deno.env.get('DASHBOARD_URL') ?? 'https://app.viniz.app').replace(/\/+$/, '')
  +
   export interface GymBranding {
  … (22 lignes de plus)
  ```

- **prod : cancel-slot : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```

- **prod : confirm-waitlist : _shared/gym-branding.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/gym-branding.ts
  +++ dépôt/_shared/gym-branding.ts
  @@ -88,2 +88,37 @@
   
  +/**
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * L'IDENTITÉ VINIZ — le PRODUIT, pas un tenant
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * 🔴 DÉPLACÉE ICI DEPUIS `auth-email-hook` (GYM-250), à l'identique. Elle y était seule
  + * parce qu'un seul courrier s'adressait au gérant ; les relances d'essai sont le second.
  + * Deux exemplaires auraient divergé au premier changement de logo — c'est le motif de
  + * `_shared/active-subscription.ts` et de `booking-guards.ts`, appliqué à la marque.
  + *
  + * La règle « pas de données de salle en dur » vise les données de TENANT, qui varient et se
  + * règlent au cockpit. Viniz n'est pas un tenant : c'est le produit. Son nom et ses couleurs
  + * sont de l'infrastructure, au même titre que LINKS_BASE ou le domaine d'envoi vérifié.
  + *
  + * ⚠️ `slug` VIDE EST VOULU : aucun Universal Link MEMBRE n'a de sens dans un courrier
  + * adressé au gérant. Ces emails passent par `ctaUrl` (une URL absolue du dashboard),
  + * jamais par `ctaPath` — et `emailShell` masque le bouton si l'URL manque.
  + *
  + * ⚠️ FOND TRANSPARENT, ET C'EST STRUCTUREL : le fond de l'en-tête vient de
  + * `secondaryColor` (#17102E), pas du fichier. Un PNG opaque peindrait un rectangle
  + * par-dessus.
  + */
  +export const VINIZ_WORDMARK_PNG = 'https://links.viniz.app/brand/viniz-wordmark-lime@2x.png'
  +
  +/** Couleur de FOND du bouton des emails Viniz. Va de pair avec `VINIZ_CTA_FG`. */
  +export const VINIZ_CTA_BG = '#4827B4'
  +/** Couleur du LIBELLÉ du bouton des emails Viniz. */
  +export const VINIZ_CTA_FG = '#C8FF3D'
  +
  +/**
  + * Adresse du dashboard, pour les boutons des courriers adressés au gérant.
  + * Même variable qu'`auth-email-hook` et `admin-create-member` — on reprend la convention
  + * plutôt que d'en inventer une troisième.
  + */
  +export const DASHBOARD_URL = (Deno.env.get('DASHBOARD_URL') ?? 'https://app.viniz.app').replace(/\/+$/, '')
  +
   export interface GymBranding {
  … (22 lignes de plus)
  ```

- **prod : create-booking : _shared/active-subscription.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/active-subscription.ts
  +++ dépôt/_shared/active-subscription.ts
  @@ -76,4 +76,9 @@
    * attendre son terme pour se réabonner (`notExpiredFilter` libère la ligne au terme).
  + *
  + * ⚠️ 'paused' Y FIGURE (GYM-190), et N'ENTRE PAS dans `ACCESS_SUBSCRIPTION_STATUSES` : un
  + * abonnement gelé n'ouvre aucun droit, mais il reprendra ses prélèvements. Laisser acheter
  + * un second abonnement pendant le gel, c'est deux prélèvements à la reprise. Même logique
  + * que 'suspended' : pas d'accès, mais l'achat est bloqué.
    */
  -export const PURCHASE_BLOCKING_STATUSES = ['active', 'canceling', 'past_due', 'suspended']
  +export const PURCHASE_BLOCKING_STATUSES = ['active', 'canceling', 'past_due', 'suspended', 'paused']
   
  ```

- **prod : create-booking : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```

- **prod : create-refund : _shared/mollie-token.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/mollie-token.ts
  +++ dépôt/_shared/mollie-token.ts
  @@ -5,11 +5,45 @@
   
  -export async function getValidMollieToken(
  +/**
  + * GYM-346 — POURQUOI LE JETON MANQUE. Trois situations très différentes étaient jusqu'ici
  + * repliées sur un même `null` :
  + *
  + *   · NOT_CONNECTED   — la salle n'a JAMAIS connecté Mollie. C'est la cause de GYM-259,
  + *                       qui a coûté deux semaines précisément parce qu'elle était
  + *                       indistinguable d'une panne.
  + *   · REFRESH_FAILED  — le jeton existe mais n'est plus rafraîchissable : le gérant doit
  + *                       reconnecter. Réessayer ne sert à rien.
  + *   · CONNECTION_REVOKED — la connexion existe mais n'est plus active.
  + *
  + * Aucune n'est réparable par le membre, et aucune ne se répare en réessayant.
  + */
  +export type MollieTokenFailure = 'NOT_CONNECTED' | 'CONNECTION_REVOKED' | 'REFRESH_FAILED'
  +
  +export type MollieTokenResult =
  +  | { ok: true; token: string }
  +  | { ok: false; reason: MollieTokenFailure }
  +
  +/**
  + * Variante de `getValidMollieToken` qui DIT POURQUOI elle échoue.
  + *
  + * ⚠️ `getValidMollieToken` est conservée juste en dessous, inchangée dans son
  + * comportement : sept autres fonctions l'appellent et n'ont pas à bouger pour ce lot.
  + */
  +export async function getMollieToken(
     supabase: SupabaseClient,
     gymId: string,
  -): Promise<string | null> {
  +): Promise<MollieTokenResult> {
     const { data, error } = await supabase.rpc('get_gym_mollie_tokens', { p_gym_id: gymId })
  -  if (error || !data || data.length === 0) return null
  +  if (error || !data || data.length === 0) {
  +    // Pas de ligne du tout : la salle n'a jamais fait la connexion OAuth.
  +    if (error) console.error('[mollie-token] rpc get_gym_mollie_tokens failed for gym:', gymId, '—', error.message)
  … (41 lignes de plus)
  ```

- **prod : delete-account : delete-account/index.ts** (différent du dépôt)

  ```diff
  --- prod/delete-account/index.ts
  +++ dépôt/delete-account/index.ts
  @@ -7,5 +7,6 @@
   // ⚠️ Décision d'archi importante (voir constats) : on N'APPELLE PAS auth.admin.deleteUser().
  -// profiles.id → auth.users(id) est ON DELETE CASCADE, et payments/bookings/member_credits/
  -// member_subscriptions/medical_notes → profiles(id) sont EUX AUSSI CASCADE. Supprimer le user
  -// auth effacerait donc en cascade TOUT le transactionnel — l'inverse du besoin. On neutralise
  +// profiles.id → auth.users(id) est ON DELETE CASCADE. Depuis GYM-114, payments/bookings/
  +// member_credits/member_subscriptions/credit_adjustments/penalties/mollie_customers/
  +// consent_history/gdpr_requests → profiles(id) sont en RESTRICT : un deleteUser serait REFUSÉ
  +// (23503) pour tout membre avec un historique, et effacerait le reste. On neutralise
   // donc le compte auth (email scrubbé vers un placeholder + bannissement + mot de passe
  ```

- **prod : get-progression : get-progression/index.ts** (différent du dépôt)

  ```diff
  --- prod/get-progression/index.ts
  +++ dépôt/get-progression/index.ts
  @@ -170,3 +170,8 @@
         for (const row of coursFavoriRows) {
  -        const ts = (row as { time_slots: { activities: { name: string } } | { activities: { name: string } }[] }).time_slots
  +        // GYM-350 — cast via `unknown`, le remède que TypeScript indique lui-même (TS2352).
  +        // Les types générés annoncent `activities` en TABLEAU ; PostgREST rend un OBJET pour une
  +        // relation vers-un. L'assertion porte sur la forme d'exécution, que les types générés
  +        // ne capturent pas. Un cast est effacé à la compilation : AUCUN changement de
  +        // comportement. La lecture défensive ci-dessous est laissée telle quelle.
  +        const ts = (row as unknown as { time_slots: { activities: { name: string } } | { activities: { name: string } }[] }).time_slots
           const arr = Array.isArray(ts) ? ts : [ts]
  @@ -190,3 +195,8 @@
         for (const row of coachFavoriRows) {
  -        const ts = (row as { time_slots: { coaches: { name: string } } | { coaches: { name: string } }[] }).time_slots
  +        // GYM-350 — cast via `unknown`, le remède que TypeScript indique lui-même (TS2352).
  +        // Les types générés annoncent `coaches` en TABLEAU ; PostgREST rend un OBJET pour une
  +        // relation vers-un. L'assertion porte sur la forme d'exécution, que les types générés
  +        // ne capturent pas. Un cast est effacé à la compilation : AUCUN changement de
  +        // comportement. La lecture défensive ci-dessous est laissée telle quelle.
  +        const ts = (row as unknown as { time_slots: { coaches: { name: string } } | { coaches: { name: string } }[] }).time_slots
           const arr = Array.isArray(ts) ? ts : [ts]
  ```

- **prod : mark-attendance : _shared/active-subscription.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/active-subscription.ts
  +++ dépôt/_shared/active-subscription.ts
  @@ -76,4 +76,9 @@
    * attendre son terme pour se réabonner (`notExpiredFilter` libère la ligne au terme).
  + *
  + * ⚠️ 'paused' Y FIGURE (GYM-190), et N'ENTRE PAS dans `ACCESS_SUBSCRIPTION_STATUSES` : un
  + * abonnement gelé n'ouvre aucun droit, mais il reprendra ses prélèvements. Laisser acheter
  + * un second abonnement pendant le gel, c'est deux prélèvements à la reprise. Même logique
  + * que 'suspended' : pas d'accès, mais l'achat est bloqué.
    */
  -export const PURCHASE_BLOCKING_STATUSES = ['active', 'canceling', 'past_due', 'suspended']
  +export const PURCHASE_BLOCKING_STATUSES = ['active', 'canceling', 'past_due', 'suspended', 'paused']
   
  ```

- **prod : mark-attendance : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```

- **prod : mollie-subscription-webhook : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -44,2 +44,3 @@
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -84,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -155,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -173,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  +    issue.push_refus = 'error'
       deps.journal('push en erreur', { ...repere, erreur: (e as Error).name })
  @@ -210,3 +224,6 @@
       async lireJeton(memberId) {
  -      const { data } = await admin.from('profiles').select('push_token').eq('id', memberId).maybeSingle()
  +      const { data, error } = await admin.from('profiles').select('push_token').eq('id', memberId).maybeSingle()
  +      // GYM-408 — une lecture en panne n'est pas « aucun jeton » : elle lève, et l'issue
  +      // porte `push_refus = 'error'` au lieu de 'no_token' (le push reste écarté).
  … (2 lignes de plus)
  ```

- **prod : mollie-webhook : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```

- **prod : notify-waitlist : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```

- **prod : process-failed-renewals : _shared/gym-branding.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/gym-branding.ts
  +++ dépôt/_shared/gym-branding.ts
  @@ -88,2 +88,37 @@
   
  +/**
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * L'IDENTITÉ VINIZ — le PRODUIT, pas un tenant
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * 🔴 DÉPLACÉE ICI DEPUIS `auth-email-hook` (GYM-250), à l'identique. Elle y était seule
  + * parce qu'un seul courrier s'adressait au gérant ; les relances d'essai sont le second.
  + * Deux exemplaires auraient divergé au premier changement de logo — c'est le motif de
  + * `_shared/active-subscription.ts` et de `booking-guards.ts`, appliqué à la marque.
  + *
  + * La règle « pas de données de salle en dur » vise les données de TENANT, qui varient et se
  + * règlent au cockpit. Viniz n'est pas un tenant : c'est le produit. Son nom et ses couleurs
  + * sont de l'infrastructure, au même titre que LINKS_BASE ou le domaine d'envoi vérifié.
  + *
  + * ⚠️ `slug` VIDE EST VOULU : aucun Universal Link MEMBRE n'a de sens dans un courrier
  + * adressé au gérant. Ces emails passent par `ctaUrl` (une URL absolue du dashboard),
  + * jamais par `ctaPath` — et `emailShell` masque le bouton si l'URL manque.
  + *
  + * ⚠️ FOND TRANSPARENT, ET C'EST STRUCTUREL : le fond de l'en-tête vient de
  + * `secondaryColor` (#17102E), pas du fichier. Un PNG opaque peindrait un rectangle
  + * par-dessus.
  + */
  +export const VINIZ_WORDMARK_PNG = 'https://links.viniz.app/brand/viniz-wordmark-lime@2x.png'
  +
  +/** Couleur de FOND du bouton des emails Viniz. Va de pair avec `VINIZ_CTA_FG`. */
  +export const VINIZ_CTA_BG = '#4827B4'
  +/** Couleur du LIBELLÉ du bouton des emails Viniz. */
  +export const VINIZ_CTA_FG = '#C8FF3D'
  +
  +/**
  + * Adresse du dashboard, pour les boutons des courriers adressés au gérant.
  + * Même variable qu'`auth-email-hook` et `admin-create-member` — on reprend la convention
  + * plutôt que d'en inventer une troisième.
  + */
  +export const DASHBOARD_URL = (Deno.env.get('DASHBOARD_URL') ?? 'https://app.viniz.app').replace(/\/+$/, '')
  +
   export interface GymBranding {
  … (22 lignes de plus)
  ```

- **prod : send-communication : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```

- **prod : send-sepa-prenotifications : _shared/gym-branding.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/gym-branding.ts
  +++ dépôt/_shared/gym-branding.ts
  @@ -88,2 +88,37 @@
   
  +/**
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * L'IDENTITÉ VINIZ — le PRODUIT, pas un tenant
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * 🔴 DÉPLACÉE ICI DEPUIS `auth-email-hook` (GYM-250), à l'identique. Elle y était seule
  + * parce qu'un seul courrier s'adressait au gérant ; les relances d'essai sont le second.
  + * Deux exemplaires auraient divergé au premier changement de logo — c'est le motif de
  + * `_shared/active-subscription.ts` et de `booking-guards.ts`, appliqué à la marque.
  + *
  + * La règle « pas de données de salle en dur » vise les données de TENANT, qui varient et se
  + * règlent au cockpit. Viniz n'est pas un tenant : c'est le produit. Son nom et ses couleurs
  + * sont de l'infrastructure, au même titre que LINKS_BASE ou le domaine d'envoi vérifié.
  + *
  + * ⚠️ `slug` VIDE EST VOULU : aucun Universal Link MEMBRE n'a de sens dans un courrier
  + * adressé au gérant. Ces emails passent par `ctaUrl` (une URL absolue du dashboard),
  + * jamais par `ctaPath` — et `emailShell` masque le bouton si l'URL manque.
  + *
  + * ⚠️ FOND TRANSPARENT, ET C'EST STRUCTUREL : le fond de l'en-tête vient de
  + * `secondaryColor` (#17102E), pas du fichier. Un PNG opaque peindrait un rectangle
  + * par-dessus.
  + */
  +export const VINIZ_WORDMARK_PNG = 'https://links.viniz.app/brand/viniz-wordmark-lime@2x.png'
  +
  +/** Couleur de FOND du bouton des emails Viniz. Va de pair avec `VINIZ_CTA_FG`. */
  +export const VINIZ_CTA_BG = '#4827B4'
  +/** Couleur du LIBELLÉ du bouton des emails Viniz. */
  +export const VINIZ_CTA_FG = '#C8FF3D'
  +
  +/**
  + * Adresse du dashboard, pour les boutons des courriers adressés au gérant.
  + * Même variable qu'`auth-email-hook` et `admin-create-member` — on reprend la convention
  + * plutôt que d'en inventer une troisième.
  + */
  +export const DASHBOARD_URL = (Deno.env.get('DASHBOARD_URL') ?? 'https://app.viniz.app').replace(/\/+$/, '')
  +
   export interface GymBranding {
  … (22 lignes de plus)
  ```

- **prod : send-subscription-reminders : _shared/gym-branding.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/gym-branding.ts
  +++ dépôt/_shared/gym-branding.ts
  @@ -88,2 +88,37 @@
   
  +/**
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * L'IDENTITÉ VINIZ — le PRODUIT, pas un tenant
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * 🔴 DÉPLACÉE ICI DEPUIS `auth-email-hook` (GYM-250), à l'identique. Elle y était seule
  + * parce qu'un seul courrier s'adressait au gérant ; les relances d'essai sont le second.
  + * Deux exemplaires auraient divergé au premier changement de logo — c'est le motif de
  + * `_shared/active-subscription.ts` et de `booking-guards.ts`, appliqué à la marque.
  + *
  + * La règle « pas de données de salle en dur » vise les données de TENANT, qui varient et se
  + * règlent au cockpit. Viniz n'est pas un tenant : c'est le produit. Son nom et ses couleurs
  + * sont de l'infrastructure, au même titre que LINKS_BASE ou le domaine d'envoi vérifié.
  + *
  + * ⚠️ `slug` VIDE EST VOULU : aucun Universal Link MEMBRE n'a de sens dans un courrier
  + * adressé au gérant. Ces emails passent par `ctaUrl` (une URL absolue du dashboard),
  + * jamais par `ctaPath` — et `emailShell` masque le bouton si l'URL manque.
  + *
  + * ⚠️ FOND TRANSPARENT, ET C'EST STRUCTUREL : le fond de l'en-tête vient de
  + * `secondaryColor` (#17102E), pas du fichier. Un PNG opaque peindrait un rectangle
  + * par-dessus.
  + */
  +export const VINIZ_WORDMARK_PNG = 'https://links.viniz.app/brand/viniz-wordmark-lime@2x.png'
  +
  +/** Couleur de FOND du bouton des emails Viniz. Va de pair avec `VINIZ_CTA_FG`. */
  +export const VINIZ_CTA_BG = '#4827B4'
  +/** Couleur du LIBELLÉ du bouton des emails Viniz. */
  +export const VINIZ_CTA_FG = '#C8FF3D'
  +
  +/**
  + * Adresse du dashboard, pour les boutons des courriers adressés au gérant.
  + * Même variable qu'`auth-email-hook` et `admin-create-member` — on reprend la convention
  + * plutôt que d'en inventer une troisième.
  + */
  +export const DASHBOARD_URL = (Deno.env.get('DASHBOARD_URL') ?? 'https://app.viniz.app').replace(/\/+$/, '')
  +
   export interface GymBranding {
  … (22 lignes de plus)
  ```

- **prod : slot-series-op : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- prod/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```

- **staging : admin-book-member : _shared/active-subscription.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/active-subscription.ts
  +++ dépôt/_shared/active-subscription.ts
  @@ -76,4 +76,9 @@
    * attendre son terme pour se réabonner (`notExpiredFilter` libère la ligne au terme).
  + *
  + * ⚠️ 'paused' Y FIGURE (GYM-190), et N'ENTRE PAS dans `ACCESS_SUBSCRIPTION_STATUSES` : un
  + * abonnement gelé n'ouvre aucun droit, mais il reprendra ses prélèvements. Laisser acheter
  + * un second abonnement pendant le gel, c'est deux prélèvements à la reprise. Même logique
  + * que 'suspended' : pas d'accès, mais l'achat est bloqué.
    */
  -export const PURCHASE_BLOCKING_STATUSES = ['active', 'canceling', 'past_due', 'suspended']
  +export const PURCHASE_BLOCKING_STATUSES = ['active', 'canceling', 'past_due', 'suspended', 'paused']
   
  ```

- **staging : admin-book-member : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```

- **staging : admin-stop-subscription : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -44,2 +44,3 @@
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -84,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -155,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -173,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  +    issue.push_refus = 'error'
       deps.journal('push en erreur', { ...repere, erreur: (e as Error).name })
  @@ -210,3 +224,6 @@
       async lireJeton(memberId) {
  -      const { data } = await admin.from('profiles').select('push_token').eq('id', memberId).maybeSingle()
  +      const { data, error } = await admin.from('profiles').select('push_token').eq('id', memberId).maybeSingle()
  +      // GYM-408 — une lecture en panne n'est pas « aucun jeton » : elle lève, et l'issue
  +      // porte `push_refus = 'error'` au lieu de 'no_token' (le push reste écarté).
  … (2 lignes de plus)
  ```

- **staging : cancel-booking : _shared/gym-branding.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/gym-branding.ts
  +++ dépôt/_shared/gym-branding.ts
  @@ -88,2 +88,37 @@
   
  +/**
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * L'IDENTITÉ VINIZ — le PRODUIT, pas un tenant
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * 🔴 DÉPLACÉE ICI DEPUIS `auth-email-hook` (GYM-250), à l'identique. Elle y était seule
  + * parce qu'un seul courrier s'adressait au gérant ; les relances d'essai sont le second.
  + * Deux exemplaires auraient divergé au premier changement de logo — c'est le motif de
  + * `_shared/active-subscription.ts` et de `booking-guards.ts`, appliqué à la marque.
  + *
  + * La règle « pas de données de salle en dur » vise les données de TENANT, qui varient et se
  + * règlent au cockpit. Viniz n'est pas un tenant : c'est le produit. Son nom et ses couleurs
  + * sont de l'infrastructure, au même titre que LINKS_BASE ou le domaine d'envoi vérifié.
  + *
  + * ⚠️ `slug` VIDE EST VOULU : aucun Universal Link MEMBRE n'a de sens dans un courrier
  + * adressé au gérant. Ces emails passent par `ctaUrl` (une URL absolue du dashboard),
  + * jamais par `ctaPath` — et `emailShell` masque le bouton si l'URL manque.
  + *
  + * ⚠️ FOND TRANSPARENT, ET C'EST STRUCTUREL : le fond de l'en-tête vient de
  + * `secondaryColor` (#17102E), pas du fichier. Un PNG opaque peindrait un rectangle
  + * par-dessus.
  + */
  +export const VINIZ_WORDMARK_PNG = 'https://links.viniz.app/brand/viniz-wordmark-lime@2x.png'
  +
  +/** Couleur de FOND du bouton des emails Viniz. Va de pair avec `VINIZ_CTA_FG`. */
  +export const VINIZ_CTA_BG = '#4827B4'
  +/** Couleur du LIBELLÉ du bouton des emails Viniz. */
  +export const VINIZ_CTA_FG = '#C8FF3D'
  +
  +/**
  + * Adresse du dashboard, pour les boutons des courriers adressés au gérant.
  + * Même variable qu'`auth-email-hook` et `admin-create-member` — on reprend la convention
  + * plutôt que d'en inventer une troisième.
  + */
  +export const DASHBOARD_URL = (Deno.env.get('DASHBOARD_URL') ?? 'https://app.viniz.app').replace(/\/+$/, '')
  +
   export interface GymBranding {
  … (22 lignes de plus)
  ```

- **staging : cancel-slot : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```

- **staging : confirm-waitlist : _shared/gym-branding.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/gym-branding.ts
  +++ dépôt/_shared/gym-branding.ts
  @@ -88,2 +88,37 @@
   
  +/**
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * L'IDENTITÉ VINIZ — le PRODUIT, pas un tenant
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * 🔴 DÉPLACÉE ICI DEPUIS `auth-email-hook` (GYM-250), à l'identique. Elle y était seule
  + * parce qu'un seul courrier s'adressait au gérant ; les relances d'essai sont le second.
  + * Deux exemplaires auraient divergé au premier changement de logo — c'est le motif de
  + * `_shared/active-subscription.ts` et de `booking-guards.ts`, appliqué à la marque.
  + *
  + * La règle « pas de données de salle en dur » vise les données de TENANT, qui varient et se
  + * règlent au cockpit. Viniz n'est pas un tenant : c'est le produit. Son nom et ses couleurs
  + * sont de l'infrastructure, au même titre que LINKS_BASE ou le domaine d'envoi vérifié.
  + *
  + * ⚠️ `slug` VIDE EST VOULU : aucun Universal Link MEMBRE n'a de sens dans un courrier
  + * adressé au gérant. Ces emails passent par `ctaUrl` (une URL absolue du dashboard),
  + * jamais par `ctaPath` — et `emailShell` masque le bouton si l'URL manque.
  + *
  + * ⚠️ FOND TRANSPARENT, ET C'EST STRUCTUREL : le fond de l'en-tête vient de
  + * `secondaryColor` (#17102E), pas du fichier. Un PNG opaque peindrait un rectangle
  + * par-dessus.
  + */
  +export const VINIZ_WORDMARK_PNG = 'https://links.viniz.app/brand/viniz-wordmark-lime@2x.png'
  +
  +/** Couleur de FOND du bouton des emails Viniz. Va de pair avec `VINIZ_CTA_FG`. */
  +export const VINIZ_CTA_BG = '#4827B4'
  +/** Couleur du LIBELLÉ du bouton des emails Viniz. */
  +export const VINIZ_CTA_FG = '#C8FF3D'
  +
  +/**
  + * Adresse du dashboard, pour les boutons des courriers adressés au gérant.
  + * Même variable qu'`auth-email-hook` et `admin-create-member` — on reprend la convention
  + * plutôt que d'en inventer une troisième.
  + */
  +export const DASHBOARD_URL = (Deno.env.get('DASHBOARD_URL') ?? 'https://app.viniz.app').replace(/\/+$/, '')
  +
   export interface GymBranding {
  … (22 lignes de plus)
  ```

- **staging : create-booking : _shared/active-subscription.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/active-subscription.ts
  +++ dépôt/_shared/active-subscription.ts
  @@ -76,4 +76,9 @@
    * attendre son terme pour se réabonner (`notExpiredFilter` libère la ligne au terme).
  + *
  + * ⚠️ 'paused' Y FIGURE (GYM-190), et N'ENTRE PAS dans `ACCESS_SUBSCRIPTION_STATUSES` : un
  + * abonnement gelé n'ouvre aucun droit, mais il reprendra ses prélèvements. Laisser acheter
  + * un second abonnement pendant le gel, c'est deux prélèvements à la reprise. Même logique
  + * que 'suspended' : pas d'accès, mais l'achat est bloqué.
    */
  -export const PURCHASE_BLOCKING_STATUSES = ['active', 'canceling', 'past_due', 'suspended']
  +export const PURCHASE_BLOCKING_STATUSES = ['active', 'canceling', 'past_due', 'suspended', 'paused']
   
  ```

- **staging : create-booking : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```

- **staging : create-refund : _shared/mollie-token.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/mollie-token.ts
  +++ dépôt/_shared/mollie-token.ts
  @@ -5,11 +5,45 @@
   
  -export async function getValidMollieToken(
  +/**
  + * GYM-346 — POURQUOI LE JETON MANQUE. Trois situations très différentes étaient jusqu'ici
  + * repliées sur un même `null` :
  + *
  + *   · NOT_CONNECTED   — la salle n'a JAMAIS connecté Mollie. C'est la cause de GYM-259,
  + *                       qui a coûté deux semaines précisément parce qu'elle était
  + *                       indistinguable d'une panne.
  + *   · REFRESH_FAILED  — le jeton existe mais n'est plus rafraîchissable : le gérant doit
  + *                       reconnecter. Réessayer ne sert à rien.
  + *   · CONNECTION_REVOKED — la connexion existe mais n'est plus active.
  + *
  + * Aucune n'est réparable par le membre, et aucune ne se répare en réessayant.
  + */
  +export type MollieTokenFailure = 'NOT_CONNECTED' | 'CONNECTION_REVOKED' | 'REFRESH_FAILED'
  +
  +export type MollieTokenResult =
  +  | { ok: true; token: string }
  +  | { ok: false; reason: MollieTokenFailure }
  +
  +/**
  + * Variante de `getValidMollieToken` qui DIT POURQUOI elle échoue.
  + *
  + * ⚠️ `getValidMollieToken` est conservée juste en dessous, inchangée dans son
  + * comportement : sept autres fonctions l'appellent et n'ont pas à bouger pour ce lot.
  + */
  +export async function getMollieToken(
     supabase: SupabaseClient,
     gymId: string,
  -): Promise<string | null> {
  +): Promise<MollieTokenResult> {
     const { data, error } = await supabase.rpc('get_gym_mollie_tokens', { p_gym_id: gymId })
  -  if (error || !data || data.length === 0) return null
  +  if (error || !data || data.length === 0) {
  +    // Pas de ligne du tout : la salle n'a jamais fait la connexion OAuth.
  +    if (error) console.error('[mollie-token] rpc get_gym_mollie_tokens failed for gym:', gymId, '—', error.message)
  … (41 lignes de plus)
  ```

- **staging : delete-account : delete-account/index.ts** (différent du dépôt)

  ```diff
  --- staging/delete-account/index.ts
  +++ dépôt/delete-account/index.ts
  @@ -7,5 +7,6 @@
   // ⚠️ Décision d'archi importante (voir constats) : on N'APPELLE PAS auth.admin.deleteUser().
  -// profiles.id → auth.users(id) est ON DELETE CASCADE, et payments/bookings/member_credits/
  -// member_subscriptions/medical_notes → profiles(id) sont EUX AUSSI CASCADE. Supprimer le user
  -// auth effacerait donc en cascade TOUT le transactionnel — l'inverse du besoin. On neutralise
  +// profiles.id → auth.users(id) est ON DELETE CASCADE. Depuis GYM-114, payments/bookings/
  +// member_credits/member_subscriptions/credit_adjustments/penalties/mollie_customers/
  +// consent_history/gdpr_requests → profiles(id) sont en RESTRICT : un deleteUser serait REFUSÉ
  +// (23503) pour tout membre avec un historique, et effacerait le reste. On neutralise
   // donc le compte auth (email scrubbé vers un placeholder + bannissement + mot de passe
  ```

- **staging : get-progression : get-progression/index.ts** (différent du dépôt)

  ```diff
  --- staging/get-progression/index.ts
  +++ dépôt/get-progression/index.ts
  @@ -170,3 +170,8 @@
         for (const row of coursFavoriRows) {
  -        const ts = (row as { time_slots: { activities: { name: string } } | { activities: { name: string } }[] }).time_slots
  +        // GYM-350 — cast via `unknown`, le remède que TypeScript indique lui-même (TS2352).
  +        // Les types générés annoncent `activities` en TABLEAU ; PostgREST rend un OBJET pour une
  +        // relation vers-un. L'assertion porte sur la forme d'exécution, que les types générés
  +        // ne capturent pas. Un cast est effacé à la compilation : AUCUN changement de
  +        // comportement. La lecture défensive ci-dessous est laissée telle quelle.
  +        const ts = (row as unknown as { time_slots: { activities: { name: string } } | { activities: { name: string } }[] }).time_slots
           const arr = Array.isArray(ts) ? ts : [ts]
  @@ -190,3 +195,8 @@
         for (const row of coachFavoriRows) {
  -        const ts = (row as { time_slots: { coaches: { name: string } } | { coaches: { name: string } }[] }).time_slots
  +        // GYM-350 — cast via `unknown`, le remède que TypeScript indique lui-même (TS2352).
  +        // Les types générés annoncent `coaches` en TABLEAU ; PostgREST rend un OBJET pour une
  +        // relation vers-un. L'assertion porte sur la forme d'exécution, que les types générés
  +        // ne capturent pas. Un cast est effacé à la compilation : AUCUN changement de
  +        // comportement. La lecture défensive ci-dessous est laissée telle quelle.
  +        const ts = (row as unknown as { time_slots: { coaches: { name: string } } | { coaches: { name: string } }[] }).time_slots
           const arr = Array.isArray(ts) ? ts : [ts]
  ```

- **staging : invite-team-member : invite-team-member/index.ts** (différent du dépôt)

  ```diff
  --- staging/invite-team-member/index.ts
  +++ dépôt/invite-team-member/index.ts
  @@ -369,2 +369,12 @@
         options: {
  +        // 🔴 GYM-330 — AUCUN CONSENTEMENT ICI NON PLUS, MÊME RAISON QU'EN
  +        // admin-create-member : personne ne consent à la place de l'invité. 3 des 50
  +        // profils sans consentement relevés en prod le 11/09 sont des gym_admin créés par
  +        // ce chemin.
  +        //
  +        // ⚠️ MAIS LE RATTRAPAGE N'EST PAS LE MÊME, ET C'EST UN MANQUE CONNU : un compte
  +        // d'équipe travaille sur le DASHBOARD, où aucun écran d'acceptation n'existe. La
  +        // porte de GYM-330 est mobile. Ces trois comptes resteront donc sans consentement
  +        // jusqu'à ce qu'un écran équivalent soit posé côté dashboard — signalé en PR, hors
  +        // de ce lot.
           data: {
  ```

- **staging : mark-attendance : _shared/active-subscription.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/active-subscription.ts
  +++ dépôt/_shared/active-subscription.ts
  @@ -76,4 +76,9 @@
    * attendre son terme pour se réabonner (`notExpiredFilter` libère la ligne au terme).
  + *
  + * ⚠️ 'paused' Y FIGURE (GYM-190), et N'ENTRE PAS dans `ACCESS_SUBSCRIPTION_STATUSES` : un
  + * abonnement gelé n'ouvre aucun droit, mais il reprendra ses prélèvements. Laisser acheter
  + * un second abonnement pendant le gel, c'est deux prélèvements à la reprise. Même logique
  + * que 'suspended' : pas d'accès, mais l'achat est bloqué.
    */
  -export const PURCHASE_BLOCKING_STATUSES = ['active', 'canceling', 'past_due', 'suspended']
  +export const PURCHASE_BLOCKING_STATUSES = ['active', 'canceling', 'past_due', 'suspended', 'paused']
   
  ```

- **staging : mark-attendance : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```

- **staging : mollie-subscription-webhook : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -44,2 +44,3 @@
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -84,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -155,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -173,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  +    issue.push_refus = 'error'
       deps.journal('push en erreur', { ...repere, erreur: (e as Error).name })
  @@ -210,3 +224,6 @@
       async lireJeton(memberId) {
  -      const { data } = await admin.from('profiles').select('push_token').eq('id', memberId).maybeSingle()
  +      const { data, error } = await admin.from('profiles').select('push_token').eq('id', memberId).maybeSingle()
  +      // GYM-408 — une lecture en panne n'est pas « aucun jeton » : elle lève, et l'issue
  +      // porte `push_refus = 'error'` au lieu de 'no_token' (le push reste écarté).
  … (2 lignes de plus)
  ```

- **staging : mollie-webhook : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```

- **staging : notify-waitlist : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```

- **staging : process-failed-renewals : _shared/gym-branding.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/gym-branding.ts
  +++ dépôt/_shared/gym-branding.ts
  @@ -88,2 +88,37 @@
   
  +/**
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * L'IDENTITÉ VINIZ — le PRODUIT, pas un tenant
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * 🔴 DÉPLACÉE ICI DEPUIS `auth-email-hook` (GYM-250), à l'identique. Elle y était seule
  + * parce qu'un seul courrier s'adressait au gérant ; les relances d'essai sont le second.
  + * Deux exemplaires auraient divergé au premier changement de logo — c'est le motif de
  + * `_shared/active-subscription.ts` et de `booking-guards.ts`, appliqué à la marque.
  + *
  + * La règle « pas de données de salle en dur » vise les données de TENANT, qui varient et se
  + * règlent au cockpit. Viniz n'est pas un tenant : c'est le produit. Son nom et ses couleurs
  + * sont de l'infrastructure, au même titre que LINKS_BASE ou le domaine d'envoi vérifié.
  + *
  + * ⚠️ `slug` VIDE EST VOULU : aucun Universal Link MEMBRE n'a de sens dans un courrier
  + * adressé au gérant. Ces emails passent par `ctaUrl` (une URL absolue du dashboard),
  + * jamais par `ctaPath` — et `emailShell` masque le bouton si l'URL manque.
  + *
  + * ⚠️ FOND TRANSPARENT, ET C'EST STRUCTUREL : le fond de l'en-tête vient de
  + * `secondaryColor` (#17102E), pas du fichier. Un PNG opaque peindrait un rectangle
  + * par-dessus.
  + */
  +export const VINIZ_WORDMARK_PNG = 'https://links.viniz.app/brand/viniz-wordmark-lime@2x.png'
  +
  +/** Couleur de FOND du bouton des emails Viniz. Va de pair avec `VINIZ_CTA_FG`. */
  +export const VINIZ_CTA_BG = '#4827B4'
  +/** Couleur du LIBELLÉ du bouton des emails Viniz. */
  +export const VINIZ_CTA_FG = '#C8FF3D'
  +
  +/**
  + * Adresse du dashboard, pour les boutons des courriers adressés au gérant.
  + * Même variable qu'`auth-email-hook` et `admin-create-member` — on reprend la convention
  + * plutôt que d'en inventer une troisième.
  + */
  +export const DASHBOARD_URL = (Deno.env.get('DASHBOARD_URL') ?? 'https://app.viniz.app').replace(/\/+$/, '')
  +
   export interface GymBranding {
  … (22 lignes de plus)
  ```

- **staging : send-communication : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```

- **staging : send-sepa-prenotifications : _shared/gym-branding.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/gym-branding.ts
  +++ dépôt/_shared/gym-branding.ts
  @@ -88,2 +88,37 @@
   
  +/**
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * L'IDENTITÉ VINIZ — le PRODUIT, pas un tenant
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * 🔴 DÉPLACÉE ICI DEPUIS `auth-email-hook` (GYM-250), à l'identique. Elle y était seule
  + * parce qu'un seul courrier s'adressait au gérant ; les relances d'essai sont le second.
  + * Deux exemplaires auraient divergé au premier changement de logo — c'est le motif de
  + * `_shared/active-subscription.ts` et de `booking-guards.ts`, appliqué à la marque.
  + *
  + * La règle « pas de données de salle en dur » vise les données de TENANT, qui varient et se
  + * règlent au cockpit. Viniz n'est pas un tenant : c'est le produit. Son nom et ses couleurs
  + * sont de l'infrastructure, au même titre que LINKS_BASE ou le domaine d'envoi vérifié.
  + *
  + * ⚠️ `slug` VIDE EST VOULU : aucun Universal Link MEMBRE n'a de sens dans un courrier
  + * adressé au gérant. Ces emails passent par `ctaUrl` (une URL absolue du dashboard),
  + * jamais par `ctaPath` — et `emailShell` masque le bouton si l'URL manque.
  + *
  + * ⚠️ FOND TRANSPARENT, ET C'EST STRUCTUREL : le fond de l'en-tête vient de
  + * `secondaryColor` (#17102E), pas du fichier. Un PNG opaque peindrait un rectangle
  + * par-dessus.
  + */
  +export const VINIZ_WORDMARK_PNG = 'https://links.viniz.app/brand/viniz-wordmark-lime@2x.png'
  +
  +/** Couleur de FOND du bouton des emails Viniz. Va de pair avec `VINIZ_CTA_FG`. */
  +export const VINIZ_CTA_BG = '#4827B4'
  +/** Couleur du LIBELLÉ du bouton des emails Viniz. */
  +export const VINIZ_CTA_FG = '#C8FF3D'
  +
  +/**
  + * Adresse du dashboard, pour les boutons des courriers adressés au gérant.
  + * Même variable qu'`auth-email-hook` et `admin-create-member` — on reprend la convention
  + * plutôt que d'en inventer une troisième.
  + */
  +export const DASHBOARD_URL = (Deno.env.get('DASHBOARD_URL') ?? 'https://app.viniz.app').replace(/\/+$/, '')
  +
   export interface GymBranding {
  … (22 lignes de plus)
  ```

- **staging : send-subscription-reminders : _shared/gym-branding.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/gym-branding.ts
  +++ dépôt/_shared/gym-branding.ts
  @@ -88,2 +88,37 @@
   
  +/**
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * L'IDENTITÉ VINIZ — le PRODUIT, pas un tenant
  + * ─────────────────────────────────────────────────────────────────────────────────────
  + * 🔴 DÉPLACÉE ICI DEPUIS `auth-email-hook` (GYM-250), à l'identique. Elle y était seule
  + * parce qu'un seul courrier s'adressait au gérant ; les relances d'essai sont le second.
  + * Deux exemplaires auraient divergé au premier changement de logo — c'est le motif de
  + * `_shared/active-subscription.ts` et de `booking-guards.ts`, appliqué à la marque.
  + *
  + * La règle « pas de données de salle en dur » vise les données de TENANT, qui varient et se
  + * règlent au cockpit. Viniz n'est pas un tenant : c'est le produit. Son nom et ses couleurs
  + * sont de l'infrastructure, au même titre que LINKS_BASE ou le domaine d'envoi vérifié.
  + *
  + * ⚠️ `slug` VIDE EST VOULU : aucun Universal Link MEMBRE n'a de sens dans un courrier
  + * adressé au gérant. Ces emails passent par `ctaUrl` (une URL absolue du dashboard),
  + * jamais par `ctaPath` — et `emailShell` masque le bouton si l'URL manque.
  + *
  + * ⚠️ FOND TRANSPARENT, ET C'EST STRUCTUREL : le fond de l'en-tête vient de
  + * `secondaryColor` (#17102E), pas du fichier. Un PNG opaque peindrait un rectangle
  + * par-dessus.
  + */
  +export const VINIZ_WORDMARK_PNG = 'https://links.viniz.app/brand/viniz-wordmark-lime@2x.png'
  +
  +/** Couleur de FOND du bouton des emails Viniz. Va de pair avec `VINIZ_CTA_FG`. */
  +export const VINIZ_CTA_BG = '#4827B4'
  +/** Couleur du LIBELLÉ du bouton des emails Viniz. */
  +export const VINIZ_CTA_FG = '#C8FF3D'
  +
  +/**
  + * Adresse du dashboard, pour les boutons des courriers adressés au gérant.
  + * Même variable qu'`auth-email-hook` et `admin-create-member` — on reprend la convention
  + * plutôt que d'en inventer une troisième.
  + */
  +export const DASHBOARD_URL = (Deno.env.get('DASHBOARD_URL') ?? 'https://app.viniz.app').replace(/\/+$/, '')
  +
   export interface GymBranding {
  … (22 lignes de plus)
  ```

- **staging : slot-series-op : _shared/notify.ts** (différent du dépôt)

  ```diff
  --- staging/_shared/notify.ts
  +++ dépôt/_shared/notify.ts
  @@ -31,3 +31,4 @@
    * Les types que cette aide écrit. Chacun figure dans `notifications_type_check` ;
  - * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391.
  + * 'credits_purchased' et 'session_updated_by_gym' y sont ajoutés par la migration GYM-391,
  + * 'subscription_stopped_by_gym' par la migration GYM-190.
    */
  @@ -41,3 +42,5 @@
     | 'subscription_payment_failed'
  +  | 'subscription_stopped_by_gym'
     | 'credits_purchased'
  +  | 'communication' // GYM-408 : message du gérant (admin-send-push)
   
  @@ -82,2 +85,9 @@
     push_attempted: boolean
  +  /**
  +   * GYM-408 — le sort du push, en CODE (jamais le message d'Expo, qui peut citer le jeton) :
  +   * null = accepté ; 'no_token' = le membre n'a pas de jeton ; 'not_requested' = `push: false` ;
  +   * 'error' = lecture du jeton ou envoi qui a levé ; sinon `motifDuRefus` de la réponse
  +   * (ex. 'notifications_disabled' quand l'offre de la salle n'inclut pas les push).
  +   */
  +  push_refus: string | null
   }
  @@ -153,3 +163,3 @@
   export async function notifierAvec(n: Notification, deps: Dependances): Promise<IssueNotification> {
  -  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false }
  +  const issue: IssueNotification = { inbox_written: false, push_sent: false, push_attempted: false, push_refus: null }
     const repere = { gym_id: n.gymId, member_id: n.memberId, type: n.type }
  @@ -171,5 +181,11 @@
         issue.push_sent = jetonsAcceptes([jeton], reponse).length === 1
  -      if (!issue.push_sent) deps.journal('push non accepté', { ...repere, motif: motifDuRefus(reponse) })
  +      if (!issue.push_sent) {
  +        issue.push_refus = motifDuRefus(reponse)
  +        deps.journal('push non accepté', { ...repere, motif: issue.push_refus })
  +      }
  +    } else {
  +      issue.push_refus = n.push === false ? 'not_requested' : 'no_token'
       }
     } catch (e) {
  … (24 lignes de plus)
  ```


## Exceptions assumées

- cron **send-payment-alerts** (prod seulement) : prod seulement, voulu : pas d'alertes sur les données de test
- cron **send-renewal-alerts** (prod seulement) : prod seulement, voulu : pas d'alertes sur les données de test

## Registre avant 20261209100000 (informatif, historique figé)

- prod : 84 fichiers avant 20261209100000, 75 retrouvés par version ou par nom, 9 sans trace (20260717120000_gym150_handle_new_user_oauth_mapping, 20260720161800_hardening_search_path, 20260720161810_hardening_rpc_acl, 20260823120000_gym248_onboarding_step_6, 20260826160000_gym102_socle_white_label, 20260827100000_gym289_my_gym_memberships, 20260827140000_gym289_revoke_anon_my_gym_memberships, 20260827160000_gym284_couleurs_defaut_null …) ; 106 lignes au registre.
- staging : 84 fichiers avant 20261209100000, 77 retrouvés par version ou par nom, 7 sans trace (20260717120000_gym150_handle_new_user_oauth_mapping, 20260720161800_hardening_search_path, 20260720161810_hardening_rpc_acl, 20260823120000_gym248_onboarding_step_6, 20260827140000_gym289_revoke_anon_my_gym_memberships, 20261120100000_gym387_contact_email, 20261122100000_gym389_app_version_policy) ; 114 lignes au registre.
