-- GYM-409, ÉTAPE 0 : CONFINEMENT DU GÉRANT À SA SALLE.
--
-- is_gym_admin() ne lit que profiles.role, sans regarder la salle. Un compte devenait
-- gérant d'une salle étrangère par trois chemins (chaîne complète : create_gym_self_serve
-- puis join_gym_self_serve('<slug deviné>') puis switch_active_gym ou PATCH profiles.gym_id) :
--   1. PATCH direct de profiles.gym_id  → garde dans enforce_gym_id_immutable (42501)
--   2. switch_active_gym                → garde dans la fonction (SECURITY DEFINER)
--   3. join_gym_self_serve              → garde avant rate limit et écriture
--   +  claim_app_gym                    → même garde, défense en profondeur
--
-- RÈGLE : un profil role = 'gym_admin' ne change jamais de salle active par le client et
-- ne rejoint aucune autre salle en self-serve. super_admin non concerné ; service_role,
-- postgres (admin, autoheal, attach_profile_to_gym) restent libres.
--
-- Corps repris des définitions DÉPLOYÉES EN PROD (fcjupgvmjkqztxtwymdb) le 09/12/2026,
-- seule la garde est ajoutée. CREATE OR REPLACE conserve propriétaire et ACL ; les GRANT
-- ci-dessous ne font que réaffirmer l'état déployé (authenticated + service_role, pas anon).

CREATE OR REPLACE FUNCTION public.enforce_gym_id_immutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF current_user IN ('service_role', 'postgres', 'supabase_admin')
     OR auth.role() = 'service_role'
  THEN
    RETURN NEW;
  END IF;

  -- 🔴 GYM-409 — UN GÉRANT NE CHANGE JAMAIS DE SALLE ACTIVE DEPUIS LE CLIENT.
  -- is_gym_admin() ne lit que profiles.role : la salle où un gym_admin est actif EST la
  -- salle qu'il administre. Le laisser se poser ailleurs (même là où il est membre) lui
  -- donnerait les droits de gérant sur une salle étrangère. OLD.role et non NEW.role :
  -- c'est l'état avant écriture qui décide (role n'est d'ailleurs pas modifiable côté client).
  IF OLD.role = 'gym_admin' AND NEW.gym_id IS DISTINCT FROM OLD.gym_id THEN
    RAISE EXCEPTION
      'GYM_ADMIN_GYM_LOCKED: un gérant ne peut pas changer de salle active (profil %)',
      OLD.id
      USING ERRCODE = '42501', HINT = 'GYM_ADMIN_GYM_LOCKED';
  END IF;

  -- 🔴 GYM-338 — LA GARDE `OLD.gym_id IS NOT NULL` A SAUTÉ. Elle laissait passer sans
  -- contrôle la transition NULL → n'importe quelle salle (ouverte par gym203 pour le heal
  -- GYM-154). Sans portée en mono-salle ; en multi, tout compte sans salle pouvait se
  -- rattacher à la salle de SON choix : sans adhésion, sans plafond, sans facturation.
  IF NEW.gym_id IS DISTINCT FROM OLD.gym_id THEN
    IF NEW.gym_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.member_gyms mg
      WHERE mg.member_id = NEW.id AND mg.gym_id = NEW.gym_id
    ) THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION
      'GYM_ID_IMMUTABLE: le rattachement à une salle ne peut pas être modifié depuis le client (profil %)',
      OLD.id
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.switch_active_gym(p_gym_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'switch_active_gym: appel non authentifié'
      USING ERRCODE = 'PT401', HINT = 'GYM_UNAUTHENTICATED';
  END IF;

  -- 🔴 GYM-409 — SECURITY DEFINER : current_user = postgres, donc le trigger
  -- enforce_gym_id_immutable est court-circuité. La garde doit vivre ICI.
  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = v_uid AND role = 'gym_admin' AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'switch_active_gym: un gérant ne peut pas changer de salle'
      USING ERRCODE = 'PT403', HINT = 'GYM_ADMIN_GYM_LOCKED';
  END IF;

  -- ⚠️ Le contrôle porte sur l'APPELANT (auth.uid()), jamais sur un paramètre.
  IF NOT EXISTS (
    SELECT 1 FROM public.member_gyms
    WHERE member_id = v_uid AND gym_id = p_gym_id
  ) THEN
    RAISE EXCEPTION 'switch_active_gym: aucune appartenance à cette salle'
      USING ERRCODE = 'PT403', HINT = 'GYM_NOT_A_MEMBER';
  END IF;

  -- GYM-300 : même prédicat que my_gym_memberships — une salle supprimée en douceur
  -- n'est ni listée, ni activable.
  IF NOT EXISTS (
    SELECT 1 FROM public.nexxia_gyms g
    WHERE g.id = p_gym_id AND g.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'switch_active_gym: cette salle n''existe plus'
      USING ERRCODE = 'PT410', HINT = 'GYM_DELETED';
  END IF;

  UPDATE public.profiles
  SET gym_id = p_gym_id, updated_at = now()
  WHERE id = v_uid;

  RETURN jsonb_build_object('status', 'switched', 'gym_id', p_gym_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.join_gym_self_serve(p_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid          uuid := auth.uid();
  v_confirmed    timestamptz;
  v_gym_id       uuid;
  v_gym_name     text;
  v_slug         text := lower(btrim(coalesce(p_slug, '')));
  v_plan         jsonb;
  v_max_members  integer;
  v_members      integer;
  v_ip           text;
  v_ident        text;
  v_attempts     integer;
  v_active       uuid;
  v_created      boolean := false;
  c_rl_action    constant text     := 'join_gym_self_serve';
  c_rl_window    constant interval := interval '1 hour';
  c_rl_max       constant integer  := 5;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'join_gym_self_serve: appel non authentifié'
      USING ERRCODE = 'PT401', HINT = 'GYM_UNAUTHENTICATED';
  END IF;

  -- 🔴 GYM-409 — SECURITY DEFINER : current_user = postgres, donc le trigger
  -- enforce_gym_id_immutable est court-circuité. La garde doit vivre ICI, AVANT le
  -- rate limit et toute écriture (member_gyms, profiles).
  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = v_uid AND role = 'gym_admin' AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'join_gym_self_serve: un gérant ne peut pas changer de salle'
      USING ERRCODE = 'PT403', HINT = 'GYM_ADMIN_GYM_LOCKED';
  END IF;

  SELECT email_confirmed_at INTO v_confirmed FROM auth.users WHERE id = v_uid;
  IF v_confirmed IS NULL THEN
    RAISE EXCEPTION 'join_gym_self_serve: email non confirmé'
      USING ERRCODE = 'PT403', HINT = 'GYM_EMAIL_NOT_CONFIRMED';
  END IF;

  v_ip := NULL;
  BEGIN
    v_ip := nullif(btrim(split_part(
      nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-forwarded-for',
      ',', 1)), '');
  EXCEPTION WHEN OTHERS THEN v_ip := NULL;
  END;

  FOREACH v_ident IN ARRAY (
    ARRAY['user:' || v_uid::text] || CASE WHEN v_ip IS NULL THEN ARRAY[]::text[]
                                          ELSE ARRAY['ip:' || v_ip] END
  ) LOOP
    INSERT INTO public.rate_limits (identifier, action, attempts, window_start)
    VALUES (v_ident, c_rl_action, 1, now())
    ON CONFLICT (identifier, action) DO UPDATE SET
      attempts = CASE WHEN rate_limits.window_start > now() - c_rl_window
                      THEN rate_limits.attempts + 1 ELSE 1 END,
      window_start = CASE WHEN rate_limits.window_start > now() - c_rl_window
                          THEN rate_limits.window_start ELSE now() END
    RETURNING attempts INTO v_attempts;

    IF v_attempts > c_rl_max THEN
      RAISE EXCEPTION 'join_gym_self_serve: trop de tentatives, réessayez plus tard'
        USING ERRCODE = 'PT429', HINT = 'GYM_RATE_LIMITED';
    END IF;
  END LOOP;

  SELECT id, name INTO v_gym_id, v_gym_name
    FROM public.nexxia_gyms
   WHERE slug = v_slug AND deleted_at IS NULL;

  IF v_gym_id IS NULL THEN
    RAISE EXCEPTION 'join_gym_self_serve: salle inconnue'
      USING ERRCODE = 'PT404', HINT = 'GYM_NOT_FOUND';
  END IF;

  -- IDEMPOTENCE D'ABORD : un membre déjà rattaché ne se heurte jamais au plafond.
  IF EXISTS (SELECT 1 FROM public.member_gyms
              WHERE member_id = v_uid AND gym_id = v_gym_id) THEN
    v_created := false;
  ELSE
    -- GYM-293b : le CŒUR, pas l'enveloppe — un candidat ne passerait pas l'ACL.
    v_plan := public.get_effective_plan_core(v_gym_id);

    IF v_plan IS NULL THEN
      RAISE EXCEPTION 'join_gym_self_serve: plan indisponible'
        USING ERRCODE = 'PT503', HINT = 'PLAN_RESOLUTION_FAILED';
    END IF;

    v_max_members := nullif(v_plan->'limits'->>'max_members', '')::integer;

    IF v_max_members IS NOT NULL THEN
      -- Le plafond se compte sur member_gyms (décision structurante GYM-102).
      SELECT count(*) INTO v_members
        FROM public.member_gyms mg
        JOIN public.profiles p ON p.id = mg.member_id
       WHERE mg.gym_id = v_gym_id AND p.role = 'member' AND p.deleted_at IS NULL;

      IF v_members >= v_max_members THEN
        RAISE EXCEPTION 'join_gym_self_serve: salle complète'
          USING ERRCODE = 'PT409', HINT = 'GYM_FULL';
      END IF;
    END IF;

    INSERT INTO public.member_gyms (member_id, gym_id)
    VALUES (v_uid, v_gym_id)
    ON CONFLICT (member_id, gym_id) DO NOTHING;
    v_created := true;
  END IF;

  -- La salle active existante n'est JAMAIS écrasée.
  SELECT gym_id INTO v_active FROM public.profiles WHERE id = v_uid;
  IF v_active IS NULL THEN
    UPDATE public.profiles SET gym_id = v_gym_id, updated_at = now() WHERE id = v_uid;
    v_active := v_gym_id;
  END IF;

  RETURN jsonb_build_object(
    'gym_id', v_gym_id, 'name', v_gym_name, 'slug', v_slug,
    'created', v_created, 'is_active', v_active = v_gym_id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_app_gym(p_gym_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'claim_app_gym: appel non authentifié'
      USING ERRCODE = 'PT401', HINT = 'GYM_UNAUTHENTICATED';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.nexxia_gyms WHERE id = p_gym_id AND dedicated_app_gym = true
  ) THEN
    RAISE EXCEPTION 'claim_app_gym: cette salle n''a pas d''application dédiée'
      USING ERRCODE = 'PT403', HINT = 'GYM_NOT_DEDICATED_APP';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_uid AND gym_id IS NOT NULL AND deleted_at IS NULL
  ) THEN
    RETURN jsonb_build_object('status', 'already_attached');
  END IF;

  -- 🔴 GYM-409 — SECURITY DEFINER : current_user = postgres, donc le trigger
  -- enforce_gym_id_immutable est court-circuité. Défense en profondeur : un gérant a
  -- toujours une salle, donc ce point n'est atteint que par un profil anormal. Placée APRÈS
  -- « already_attached » : la réparation appelée à chaque login reste un no-op.
  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = v_uid AND role = 'gym_admin' AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'claim_app_gym: un gérant ne peut pas changer de salle'
      USING ERRCODE = 'PT403', HINT = 'GYM_ADMIN_GYM_LOCKED';
  END IF;

  INSERT INTO public.member_gyms (member_id, gym_id)
  VALUES (v_uid, p_gym_id)
  ON CONFLICT (member_id, gym_id) DO NOTHING;

  UPDATE public.profiles SET gym_id = p_gym_id, updated_at = now()
   WHERE id = v_uid AND gym_id IS NULL AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'already_attached');
  END IF;

  RETURN jsonb_build_object('status', 'attached', 'gym_id', p_gym_id);
END;
$function$;

-- ACL : identiques à l'état déployé (relu le 09/12/2026 sur prod et staging).
REVOKE ALL ON FUNCTION public.switch_active_gym(uuid)     FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.join_gym_self_serve(text)   FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.claim_app_gym(uuid)         FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.switch_active_gym(uuid)   TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.join_gym_self_serve(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_app_gym(uuid)       TO authenticated, service_role;
