-- GYM-443 : banc des droits d'abonnement à la date du cours (create_booking_atomic, promote_waitlist_atomic).
--
-- À JOUER SUR LE STAGING (buovgpokubrkejunmauq) UNIQUEMENT, par le connecteur MCP : UNE SEULE requête
-- (le bloc DO ci-dessous). Il crée ses données, appelle les RPC, puis finit TOUJOURS par RAISE EXCEPTION
-- portant le relevé complet : rien ne persiste. L'erreur 'RELEVE {...}' est le résultat attendu.
-- Relevé (jeton = statut|credit_debited|delta crédits|débit tracé|lignes bookings du créneau) : tableau json de {cas, attendu, obtenu, ok, rouge_avant} + 'ko' (nombre de cas ok=false).
--
-- COLONNES SUPPOSÉES (à vérifier dans information_schema avant de jouer) :
--   activities(id, gym_id, name, slug, duration_min, default_capacity, requires_coach, is_free)
--     ; unicité (gym_id, slug) ; requires_coach boolean existe (précédent gym428_cours_gratuit.sql).
--   time_slots(id, gym_id, activity_id, starts_at, ends_at, capacity, status) ; starts_at/ends_at NOT NULL.
--   member_subscriptions(id, gym_id, member_id, status, starts_at NOT NULL, ends_at nullable) ;
--     status accepte 'active','canceling','past_due','expired'.
--   member_credits(id, gym_id, member_id, credits_total, credits_used, credits_remaining GENERATED, expires_at).
--   bookings(id, member_id, slot_id, gym_id, status, idempotency_key, waitlist_position, debited_credit_id) ;
--     index unique (slot_id, member_id) : chaque cas a son propre créneau.
--   nexxia_gyms.max_active_bookings (mis à NULL dans le bloc).
--   debit_credit_fifo(member, gym, booking) lève 'NO_CREDIT' sans crédit utilisable.
--
-- RÈGLE (avenant F3) : status IN ('active','canceling','past_due') ET ms.starts_at < slot.ends_at
--   ET (ms.ends_at IS NULL OU ms.ends_at > slot.starts_at). Un abonnement qui commence PENDANT le cours le couvre.
-- ROUGES ATTENDUS AVANT LA MIGRATION 20261220140000 (le droit était fourni par l'appelant / now()) :
--   b2 (p_has_subscription=true, cours après ends_at : acceptée sans débit), c2 (idem avec crédit : pas de débit),
--   d1, d2 (promotion après ends_at : now() couvre encore l'abonnement), e (p=false : débite à tort),
--   e2 (idem), f (p=true : pas de débit alors que non couvert), h (ends_at = début du cours : p=true, pas de débit),
--   i1 / i2 (abonnement qui commence pendant le cours ou à son début, p=false : débite à tort),
--   f' (abonnement à début+5 min, p=false : débite à tort), f''1 / f''2 (abonnement à la fin du cours, ou 1 h après,
--   p=true : pas de débit alors que non couvert), j (past_due couvrant, p=false : débite à tort),
--   F1-b (réactivation sous abonnement après annulation tardive : debited_credit_id périmé conservé),
--   F1-d (waitlist_join_atomic sur une ligne annulée : debited_credit_id périmé conservé),
--   d2b (trace = credit_id renvoyé), F1-e (annulation de créneau puis réactivation sous abonnement : double
--   remboursement), F1-f (promotion sous abonnement : trace périmée conservée), F1-g (double appui : réservation
--   confirmée rétrogradée en file par waitlist_join_atomic au lieu de BOOKING_NOT_FOUND).
--   Verts avant ET après : a, b1, c1, d3, g1, g2, F1-a, F1-c, ACL.
--   Blocs F1 : jeton = statut|credit_debited|debited_credit_id NULL ?|delta crédits (pas le jeton à 5 champs).

DO $banc$
DECLARE
  c_gym  constant uuid := 'a0000000-0000-0000-0000-0000000005ba';
  c_m    constant uuid := 'c1000000-0000-0000-0000-000000000003'; -- r2
  v_t0       timestamptz := now() + interval '10 days';
  v_act_paid uuid;
  v_act_free uuid;
  v_cases    jsonb;
  v_c        jsonb;
  v_rel      jsonb := '[]'::jsonb;
  v_slot     uuid;
  v_bk       uuid;
  v_res      jsonb;
  v_err      text;
  v_used0    integer;
  v_used1    integer;
  v_dbit     boolean;
  v_rows     integer;
  v_exp      text;
  v_obt      text;
  v_tok      text;
  v_flag     text;
  v_ko       integer;
  v_c1       uuid;
  v_c2       uuid;
  v_dc       uuid;
  v_dnull    boolean;
BEGIN
  PERFORM set_config('search_path', 'public', true);

  UPDATE nexxia_gyms SET max_active_bookings = NULL WHERE id = c_gym;

  INSERT INTO activities (gym_id, name, slug, duration_min, default_capacity, requires_coach)
  VALUES (c_gym, 'GYM443 payant', 'gym443-payant', 60, 8, false) RETURNING id INTO v_act_paid;
  INSERT INTO activities (gym_id, name, slug, duration_min, default_capacity, requires_coach)
  VALUES (c_gym, 'GYM443 gratuit', 'gym443-gratuit', 60, 8, false) RETURNING id INTO v_act_free;
  UPDATE activities SET is_free = true WHERE id = v_act_free;

  -- k = book | promote ; sub = statut ou null ; s / e = début / fin de l'abonnement en jours relatifs au
  -- cours de référence t0 (e null = sans fin) ; off = décalage du cours en jours ; cr = crédits donnés ;
  -- p = p_has_subscription passé ; free = cours gratuit ; x = attendu (jeton, flag, delta de crédits, débit posé).
  v_cases := $j$[
   {"cas":"a  canceling, cours avant ends_at, p=true : confirmé sans débit","k":"book","sub":"canceling","s":-40,"e":1,"off":0,"cr":0,"p":true,"x":["confirmed","false",0,false],"rouge":false},
   {"cas":"b1 canceling, cours après ends_at, 0 crédit, p=false : NO_CREDIT, aucune ligne","k":"book","sub":"canceling","s":-40,"e":1,"off":3,"cr":0,"p":false,"x":["ERR:NO_CREDIT","-",0,false],"rouge":false},
   {"cas":"b2 canceling, cours après ends_at, 0 crédit, p=TRUE (appelant) : NO_CREDIT, aucune ligne","k":"book","sub":"canceling","s":-40,"e":1,"off":3,"cr":0,"p":true,"x":["ERR:NO_CREDIT","-",0,false],"rouge":true},
   {"cas":"c1 canceling, cours après ends_at, 1 crédit, p=false : débit","k":"book","sub":"canceling","s":-40,"e":1,"off":3,"cr":1,"p":false,"x":["confirmed","true",1,true],"rouge":false},
   {"cas":"c2 canceling, cours après ends_at, 1 crédit, p=TRUE : débit quand même","k":"book","sub":"canceling","s":-40,"e":1,"off":3,"cr":1,"p":true,"x":["confirmed","true",1,true],"rouge":true},
   {"cas":"d1 waitlist, après ends_at, 0 crédit : skipped NO_CREDIT","k":"promote","sub":"canceling","s":-40,"e":1,"off":3,"cr":0,"p":false,"x":["skipped:NO_CREDIT","-",0,false],"rouge":true},
   {"cas":"d2 waitlist, après ends_at, 1 crédit : promu avec débit","k":"promote","sub":"canceling","s":-40,"e":1,"off":3,"cr":1,"p":false,"x":["promoted","true",1,true],"rouge":true},
   {"cas":"d3 waitlist, avant ends_at, 1 crédit : promu sans débit","k":"promote","sub":"canceling","s":-40,"e":1,"off":0,"cr":1,"p":false,"x":["promoted","false",0,false],"rouge":false},
   {"cas":"e  active couvrante, 1 crédit, p=false : confirmé sans débit","k":"book","sub":"active","s":-40,"e":60,"off":0,"cr":1,"p":false,"x":["confirmed","false",0,false],"rouge":true},
   {"cas":"e2 active sans fin, 1 crédit, p=false : confirmé sans débit","k":"book","sub":"active","s":-40,"e":null,"off":0,"cr":1,"p":false,"x":["confirmed","false",0,false],"rouge":true},
   {"cas":"f  active starts_at futur, cours avant starts_at, 1 crédit, p=true : débit (non couvert)","k":"book","sub":"active","s":5,"e":null,"off":0,"cr":1,"p":true,"x":["confirmed","true",1,true],"rouge":true},
   {"cas":"g1 cours gratuit, ni abonnement ni crédit, p=false : confirmé sans débit","k":"book","sub":null,"s":0,"e":null,"off":0,"cr":0,"p":false,"free":true,"x":["confirmed","false",0,false],"rouge":false},
   {"cas":"g2 cours gratuit, abonnement expiré hors période, 1 crédit, p=true : sans débit","k":"book","sub":"canceling","s":-40,"e":1,"off":3,"cr":1,"p":true,"free":true,"x":["confirmed","false",0,false],"rouge":false},
   {"cas":"h  borne : ends_at = début du cours, 1 crédit, p=true : débit (strict)","k":"book","sub":"canceling","s":-40,"e":2,"off":2,"cr":1,"p":true,"x":["confirmed","true",1,true],"rouge":true},
   {"cas":"i1 abonnement qui commence PENDANT le cours (début + 30 min), 1 crédit, p=false : sans débit","k":"book","sub":"active","sm":30,"e":null,"off":4,"cr":1,"p":false,"x":["confirmed","false",0,false],"rouge":true},
   {"cas":"i2 abonnement qui commence au début exact du cours, 1 crédit, p=false : sans débit","k":"book","sub":"active","sm":0,"e":null,"off":4,"cr":1,"p":false,"x":["confirmed","false",0,false],"rouge":true},
   {"cas":"f' cours 1 h, abonnement actif à début+5 min sans fin, 1 crédit, p=false : couvert, sans débit","k":"book","sub":"active","sm":5,"e":null,"off":0,"cr":1,"p":false,"x":["confirmed","false",0,false],"rouge":true},
   {"cas":"f''1 abonnement qui commence à la FIN exacte du cours, 1 crédit, p=true : débit (strict)","k":"book","sub":"active","sm":60,"e":null,"off":0,"cr":1,"p":true,"x":["confirmed","true",1,true],"rouge":true},
   {"cas":"f''2 abonnement qui commence 1 h après la fin du cours, 1 crédit, p=true : débit","k":"book","sub":"active","sm":120,"e":null,"off":0,"cr":1,"p":true,"x":["confirmed","true",1,true],"rouge":true},
   {"cas":"j  past_due couvrant, 1 crédit, p=false : sans débit","k":"book","sub":"past_due","s":-40,"e":60,"off":0,"cr":1,"p":false,"x":["confirmed","false",0,false],"rouge":true}
  ]$j$::jsonb;

  FOR v_c IN SELECT value FROM jsonb_array_elements(v_cases) LOOP
    -- remise à neutre de r2 dans la salle
    UPDATE member_subscriptions SET status = 'expired' WHERE member_id = c_m AND gym_id = c_gym AND status <> 'expired';
    UPDATE member_credits SET credits_used = credits_total WHERE member_id = c_m AND gym_id = c_gym;

    INSERT INTO time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym,
            CASE WHEN v_c->>'free' = 'true' THEN v_act_free ELSE v_act_paid END,
            v_t0 + (v_c->>'off')::numeric * interval '1 day',
            v_t0 + (v_c->>'off')::numeric * interval '1 day' + interval '1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;

    IF v_c->>'sub' IS NOT NULL THEN
      INSERT INTO member_subscriptions (gym_id, member_id, status, starts_at, ends_at)
      VALUES (c_gym, c_m, v_c->>'sub',
              -- "sm" = minutes relatives au DÉBUT du cours ; sinon "s" = jours relatifs à t0.
              CASE WHEN v_c ? 'sm' THEN v_t0 + (v_c->>'off')::numeric * interval '1 day' + (v_c->>'sm')::numeric * interval '1 minute'
                   ELSE v_t0 + (v_c->>'s')::numeric * interval '1 day' END,
              CASE WHEN v_c->>'e' IS NULL THEN NULL ELSE v_t0 + (v_c->>'e')::numeric * interval '1 day' END);
    END IF;

    IF (v_c->>'cr')::int > 0 THEN
      INSERT INTO member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
      VALUES (c_gym, c_m, (v_c->>'cr')::int, 0, now() + interval '400 days');
    END IF;

    IF v_c->>'k' = 'promote' THEN
      INSERT INTO bookings (member_id, slot_id, gym_id, status, idempotency_key, waitlist_position)
      VALUES (c_m, v_slot, c_gym, 'waitlisted', c_m::text || '-' || v_slot::text, 1) RETURNING id INTO v_bk;
    END IF;

    SELECT coalesce(sum(credits_used), 0) INTO v_used0 FROM member_credits WHERE member_id = c_m AND gym_id = c_gym;

    v_res := NULL; v_err := NULL;
    BEGIN
      IF v_c->>'k' = 'promote' THEN
        v_res := promote_waitlist_atomic(v_bk);
      ELSE
        v_res := create_booking_atomic(c_m, v_slot, c_gym, (v_c->>'p')::boolean);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_err := SQLERRM;
    END;

    SELECT coalesce(sum(credits_used), 0) INTO v_used1 FROM member_credits WHERE member_id = c_m AND gym_id = c_gym;
    SELECT count(*) INTO v_rows FROM bookings WHERE member_id = c_m AND slot_id = v_slot;
    SELECT EXISTS (SELECT 1 FROM bookings WHERE member_id = c_m AND slot_id = v_slot AND debited_credit_id IS NOT NULL) INTO v_dbit;

    IF v_err IS NOT NULL THEN
      v_tok := 'ERR:' || v_err; v_flag := '-';
    ELSIF v_res->>'status' = 'skipped' THEN
      v_tok := 'skipped:' || (v_res->>'reason'); v_flag := '-';
    ELSE
      v_tok := v_res->>'status'; v_flag := coalesce(v_res->>'credit_debited', '-');
    END IF;

    v_exp := (v_c->'x'->>0) || '|' || (v_c->'x'->>1) || '|' || (v_c->'x'->>2) || '|' || (v_c->'x'->>3)
             || '|' || CASE WHEN (v_c->'x'->>0) LIKE 'ERR:%' THEN 0 ELSE 1 END;
    v_obt := v_tok || '|' || v_flag || '|' || (v_used1 - v_used0) || '|' || v_dbit || '|' || v_rows;

    v_rel := v_rel || jsonb_build_object('cas', v_c->>'cas', 'attendu', v_exp, 'obtenu', v_obt,
               'ok', v_exp = v_obt, 'rouge_avant', (v_c->>'rouge')::boolean,
               'lignes_bookings', v_rows);

    -- d2 : le crédit tracé sur la réservation promue est celui que la RPC renvoie (credit_id), non NULL.
    IF v_c->>'cas' LIKE 'd2%' THEN
      SELECT debited_credit_id INTO v_dc FROM bookings WHERE member_id = c_m AND slot_id = v_slot;
      v_rel := v_rel || jsonb_build_object('cas', 'd2b waitlist promue avec débit : debited_credit_id = credit_id renvoyé (non NULL)',
                 'attendu', 'trace = credit_id non NULL', 'obtenu', coalesce(v_dc::text, 'NULL') || ' / ' || coalesce(v_res->>'credit_id', 'NULL'),
                 'ok', v_dc IS NOT NULL AND v_dc::text IS NOT DISTINCT FROM (v_res->>'credit_id'), 'rouge_avant', true);
    END IF;
  END LOOP;


  -- ───────────── F1 : debited_credit_id reflète le débit de la réservation courante ─────────────
  -- Le « cancel » ci-dessous reproduit cancel-booking (remboursement ciblé) : il rembourse SEULEMENT si
  -- debited_credit_id n'est pas NULL (credits_used - 1 sur ce crédit, puis debited_credit_id = NULL), sinon
  -- il ne fait que passer la ligne en 'cancelled'. L'annulation TARDIVE ne rembourse pas et garde la trace.
  -- Jeton F1 = statut|credit_debited|debited_credit_id NULL ?|delta crédits.

  -- F1-a : débit -> annulation remboursée -> réactivation sous abonnement -> 2e annulation : solde = départ.
  BEGIN
    UPDATE member_subscriptions SET status = 'expired' WHERE member_id = c_m AND gym_id = c_gym AND status <> 'expired';
    UPDATE member_credits SET credits_used = credits_total WHERE member_id = c_m AND gym_id = c_gym;
    INSERT INTO time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_paid, v_t0 + interval '20 days', v_t0 + interval '20 days' + interval '1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, c_m, 1, 0, now() + interval '400 days') RETURNING id INTO v_c1;
    SELECT coalesce(sum(credits_used), 0) INTO v_used0 FROM member_credits WHERE member_id = c_m AND gym_id = c_gym;
    v_res := create_booking_atomic(c_m, v_slot, c_gym, false);
    v_bk := (v_res->>'booking_id')::uuid;
    SELECT debited_credit_id INTO v_dc FROM bookings WHERE id = v_bk;
    IF v_dc IS DISTINCT FROM v_c1 THEN v_rel := v_rel || jsonb_build_object('cas','F1-a prérequis : débit tracé sur le crédit','attendu',v_c1::text,'obtenu',coalesce(v_dc::text,'NULL'),'ok',false,'rouge_avant',false); END IF;
    -- 1re annulation (remboursée)
    UPDATE member_credits SET credits_used = credits_used - 1 WHERE id = v_dc;
    UPDATE bookings SET debited_credit_id = NULL, status = 'cancelled', cancelled_at = now() WHERE id = v_bk;
    INSERT INTO member_subscriptions (gym_id, member_id, status, starts_at, ends_at)
    VALUES (c_gym, c_m, 'active', v_t0 - interval '40 days', NULL);
    v_res := create_booking_atomic(c_m, v_slot, c_gym, true, v_bk);
    SELECT debited_credit_id IS NULL INTO v_dnull FROM bookings WHERE id = v_bk;
    -- 2e annulation : rembourse seulement si debited_credit_id non NULL
    SELECT debited_credit_id INTO v_dc FROM bookings WHERE id = v_bk;
    IF v_dc IS NOT NULL THEN
      UPDATE member_credits SET credits_used = credits_used - 1 WHERE id = v_dc;
    END IF;
    UPDATE bookings SET debited_credit_id = NULL, status = 'cancelled', cancelled_at = now() WHERE id = v_bk;
    SELECT coalesce(sum(credits_used), 0) INTO v_used1 FROM member_credits WHERE member_id = c_m AND gym_id = c_gym;
    v_exp := 'confirmed|false|true|0'; v_obt := (v_res->>'status') || '|' || (v_res->>'credit_debited') || '|' || v_dnull || '|' || (v_used1 - v_used0);
    v_rel := v_rel || jsonb_build_object('cas','F1-a débit, annulation remboursée, réactivation sous abonnement, 2e annulation : aucun 2e remboursement, solde = départ','attendu',v_exp,'obtenu',v_obt,'ok',v_exp = v_obt,'rouge_avant',false);
  EXCEPTION WHEN OTHERS THEN
    v_rel := v_rel || jsonb_build_object('cas','F1-a erreur inattendue','attendu','aucune erreur','obtenu',SQLERRM,'ok',false,'rouge_avant',false);
  END;

  -- F1-b : débit -> annulation TARDIVE (pas de remboursement, trace conservée) -> réactivation sous abonnement
  --        -> 2e annulation dans les délais : aucun remboursement ; le crédit perdu reste consommé (solde = départ + 1).
  BEGIN
    UPDATE member_subscriptions SET status = 'expired' WHERE member_id = c_m AND gym_id = c_gym AND status <> 'expired';
    UPDATE member_credits SET credits_used = credits_total WHERE member_id = c_m AND gym_id = c_gym;
    INSERT INTO time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_paid, v_t0 + interval '21 days', v_t0 + interval '21 days' + interval '1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, c_m, 1, 0, now() + interval '400 days') RETURNING id INTO v_c1;
    SELECT coalesce(sum(credits_used), 0) INTO v_used0 FROM member_credits WHERE member_id = c_m AND gym_id = c_gym;
    v_res := create_booking_atomic(c_m, v_slot, c_gym, false);
    v_bk := (v_res->>'booking_id')::uuid;
    UPDATE bookings SET status = 'cancelled', cancelled_at = now(), is_late_cancel = true WHERE id = v_bk;  -- trace conservée
    INSERT INTO member_subscriptions (gym_id, member_id, status, starts_at, ends_at)
    VALUES (c_gym, c_m, 'active', v_t0 - interval '40 days', NULL);
    v_res := create_booking_atomic(c_m, v_slot, c_gym, true, v_bk);
    SELECT debited_credit_id IS NULL INTO v_dnull FROM bookings WHERE id = v_bk;
    SELECT debited_credit_id INTO v_dc FROM bookings WHERE id = v_bk;
    IF v_dc IS NOT NULL THEN
      UPDATE member_credits SET credits_used = credits_used - 1 WHERE id = v_dc;
    END IF;
    UPDATE bookings SET debited_credit_id = NULL, status = 'cancelled', cancelled_at = now() WHERE id = v_bk;
    SELECT coalesce(sum(credits_used), 0) INTO v_used1 FROM member_credits WHERE member_id = c_m AND gym_id = c_gym;
    v_exp := 'confirmed|false|true|1'; v_obt := (v_res->>'status') || '|' || (v_res->>'credit_debited') || '|' || v_dnull || '|' || (v_used1 - v_used0);
    v_rel := v_rel || jsonb_build_object('cas','F1-b annulation tardive, réactivation sous abonnement : trace NULL, 2e annulation sans remboursement, solde = départ + 1','attendu',v_exp,'obtenu',v_obt,'ok',v_exp = v_obt,'rouge_avant',true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := v_rel || jsonb_build_object('cas','F1-b erreur inattendue','attendu','aucune erreur','obtenu',SQLERRM,'ok',false,'rouge_avant',false);
  END;

  -- F1-c : réactivation payante sans abonnement d'une ligne annulée tardivement (ancien débit C1) :
  --        debited_credit_id = le NOUVEAU crédit (C2), pas C1.
  BEGIN
    UPDATE member_subscriptions SET status = 'expired' WHERE member_id = c_m AND gym_id = c_gym AND status <> 'expired';
    UPDATE member_credits SET credits_used = credits_total WHERE member_id = c_m AND gym_id = c_gym;
    INSERT INTO time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_paid, v_t0 + interval '22 days', v_t0 + interval '22 days' + interval '1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, c_m, 1, 0, now() + interval '100 days') RETURNING id INTO v_c1;
    INSERT INTO member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, c_m, 1, 0, now() + interval '200 days') RETURNING id INTO v_c2;
    v_res := create_booking_atomic(c_m, v_slot, c_gym, false);   -- FIFO : débite C1 (expire en premier)
    v_bk := (v_res->>'booking_id')::uuid;
    UPDATE bookings SET status = 'cancelled', cancelled_at = now(), is_late_cancel = true WHERE id = v_bk;  -- C1 reste consommé et tracé
    v_res := create_booking_atomic(c_m, v_slot, c_gym, false, v_bk);   -- réactivation payante : débite C2
    SELECT debited_credit_id INTO v_dc FROM bookings WHERE id = v_bk;
    v_exp := 'confirmed|true|' || v_c2::text || '|' || v_c2::text;
    v_obt := (v_res->>'status') || '|' || (v_res->>'credit_debited') || '|' || coalesce(v_dc::text, 'NULL') || '|' || coalesce(v_res->>'credit_id', 'NULL');
    v_rel := v_rel || jsonb_build_object('cas','F1-c réactivation payante après annulation tardive (C1) : debited_credit_id = nouveau crédit C2 = credit_id renvoyé','attendu',v_exp,'obtenu',v_obt,'ok',v_exp = v_obt AND v_c1 <> v_c2,'rouge_avant',false);
  EXCEPTION WHEN OTHERS THEN
    v_rel := v_rel || jsonb_build_object('cas','F1-c erreur inattendue','attendu','aucune erreur','obtenu',SQLERRM,'ok',false,'rouge_avant',false);
  END;

  -- F1-d : waitlist_join_atomic sur une ligne annulée portant un debited_credit_id périmé -> NULL.
  BEGIN
    UPDATE member_subscriptions SET status = 'expired' WHERE member_id = c_m AND gym_id = c_gym AND status <> 'expired';
    UPDATE member_credits SET credits_used = credits_total WHERE member_id = c_m AND gym_id = c_gym;
    INSERT INTO time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_paid, v_t0 + interval '23 days', v_t0 + interval '23 days' + interval '1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, c_m, 1, 0, now() + interval '400 days') RETURNING id INTO v_c1;
    v_res := create_booking_atomic(c_m, v_slot, c_gym, false);
    v_bk := (v_res->>'booking_id')::uuid;
    UPDATE bookings SET status = 'cancelled', cancelled_at = now(), is_late_cancel = true WHERE id = v_bk;  -- trace périmée conservée
    v_res := waitlist_join_atomic(c_m, v_slot, c_gym, v_bk);
    SELECT debited_credit_id IS NULL INTO v_dnull FROM bookings WHERE id = v_bk;
    v_exp := 'waitlisted|true'; v_obt := (v_res->>'status') || '|' || v_dnull;
    v_rel := v_rel || jsonb_build_object('cas','F1-d waitlist_join_atomic sur ligne annulée avec trace périmée : debited_credit_id NULL','attendu',v_exp,'obtenu',v_obt,'ok',v_exp = v_obt,'rouge_avant',true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := v_rel || jsonb_build_object('cas','F1-d erreur inattendue','attendu','aucune erreur','obtenu',SQLERRM,'ok',false,'rouge_avant',false);
  END;

  -- F1-e : débit (C1) -> annulation DU CRÉNEAU par la salle (cancel_slot_atomic rembourse, trace conservée)
  --        -> créneau remis 'scheduled' -> réactivation sous abonnement (trace NULL) -> 2e annulation (comme cancel-booking :
  --        rembourse seulement si trace non NULL) : solde = départ (pas de double remboursement).
  BEGIN
    UPDATE member_subscriptions SET status = 'expired' WHERE member_id = c_m AND gym_id = c_gym AND status <> 'expired';
    UPDATE member_credits SET credits_used = credits_total WHERE member_id = c_m AND gym_id = c_gym;
    INSERT INTO time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_paid, v_t0 + interval '24 days', v_t0 + interval '24 days' + interval '1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, c_m, 1, 0, now() + interval '400 days') RETURNING id INTO v_c1;
    SELECT coalesce(sum(credits_used), 0) INTO v_used0 FROM member_credits WHERE member_id = c_m AND gym_id = c_gym;
    v_res := create_booking_atomic(c_m, v_slot, c_gym, false);
    v_bk := (v_res->>'booking_id')::uuid;
    PERFORM cancel_slot_atomic(v_slot, 'gym443 banc');
    UPDATE time_slots SET status = 'scheduled', cancelled_at = NULL WHERE id = v_slot;
    INSERT INTO member_subscriptions (gym_id, member_id, status, starts_at, ends_at)
    VALUES (c_gym, c_m, 'active', v_t0 - interval '40 days', NULL);
    v_res := create_booking_atomic(c_m, v_slot, c_gym, true, v_bk);
    SELECT debited_credit_id IS NULL INTO v_dnull FROM bookings WHERE id = v_bk;
    SELECT debited_credit_id INTO v_dc FROM bookings WHERE id = v_bk;
    IF v_dc IS NOT NULL THEN
      UPDATE member_credits SET credits_used = credits_used - 1 WHERE id = v_dc;
    END IF;
    UPDATE bookings SET debited_credit_id = NULL, status = 'cancelled', cancelled_at = now() WHERE id = v_bk;
    SELECT coalesce(sum(credits_used), 0) INTO v_used1 FROM member_credits WHERE member_id = c_m AND gym_id = c_gym;
    v_exp := 'confirmed|false|true|0'; v_obt := (v_res->>'status') || '|' || (v_res->>'credit_debited') || '|' || v_dnull || '|' || (v_used1 - v_used0);
    v_rel := v_rel || jsonb_build_object('cas','F1-e débit, annulation du créneau (remboursé), réactivation sous abonnement, 2e annulation : aucun 2e remboursement, solde = départ','attendu',v_exp,'obtenu',v_obt,'ok',v_exp = v_obt,'rouge_avant',true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := v_rel || jsonb_build_object('cas','F1-e erreur inattendue','attendu','aucune erreur','obtenu',SQLERRM,'ok',false,'rouge_avant',false);
  END;

  -- F1-f : promote_waitlist_atomic sous abonnement couvrant sur une ligne 'waitlisted' à trace périmée -> promue, sans débit, trace NULL.
  BEGIN
    UPDATE member_subscriptions SET status = 'expired' WHERE member_id = c_m AND gym_id = c_gym AND status <> 'expired';
    UPDATE member_credits SET credits_used = credits_total WHERE member_id = c_m AND gym_id = c_gym;
    INSERT INTO time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_paid, v_t0 + interval '25 days', v_t0 + interval '25 days' + interval '1 hour', 8, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, c_m, 1, 1, now() + interval '400 days') RETURNING id INTO v_c1;
    INSERT INTO member_subscriptions (gym_id, member_id, status, starts_at, ends_at)
    VALUES (c_gym, c_m, 'active', v_t0 - interval '40 days', NULL);
    INSERT INTO bookings (member_id, slot_id, gym_id, status, idempotency_key, waitlist_position, debited_credit_id)
    VALUES (c_m, v_slot, c_gym, 'waitlisted', c_m::text || '-' || v_slot::text, 1, v_c1) RETURNING id INTO v_bk;
    SELECT coalesce(sum(credits_used), 0) INTO v_used0 FROM member_credits WHERE member_id = c_m AND gym_id = c_gym;
    v_res := promote_waitlist_atomic(v_bk);
    SELECT debited_credit_id IS NULL INTO v_dnull FROM bookings WHERE id = v_bk;
    SELECT coalesce(sum(credits_used), 0) INTO v_used1 FROM member_credits WHERE member_id = c_m AND gym_id = c_gym;
    v_exp := 'promoted|false|true|0'; v_obt := (v_res->>'status') || '|' || (v_res->>'credit_debited') || '|' || v_dnull || '|' || (v_used1 - v_used0);
    v_rel := v_rel || jsonb_build_object('cas','F1-f promotion sous abonnement d''une ligne en file à trace périmée : sans débit, trace NULL','attendu',v_exp,'obtenu',v_obt,'ok',v_exp = v_obt,'rouge_avant',true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := v_rel || jsonb_build_object('cas','F1-f erreur inattendue','attendu','aucune erreur','obtenu',SQLERRM,'ok',false,'rouge_avant',false);
  END;

  -- F1-g : double appui sur la dernière place. A réactive et confirme (débit), B (même id) rejoint la file :
  --        BOOKING_NOT_FOUND, la réservation confirmée de A reste 'confirmed' avec sa trace.
  BEGIN
    UPDATE member_subscriptions SET status = 'expired' WHERE member_id = c_m AND gym_id = c_gym AND status <> 'expired';
    UPDATE member_credits SET credits_used = credits_total WHERE member_id = c_m AND gym_id = c_gym;
    INSERT INTO time_slots (gym_id, activity_id, starts_at, ends_at, capacity, status)
    VALUES (c_gym, v_act_paid, v_t0 + interval '26 days', v_t0 + interval '26 days' + interval '1 hour', 1, 'scheduled')
    RETURNING id INTO v_slot;
    INSERT INTO member_credits (gym_id, member_id, credits_total, credits_used, expires_at)
    VALUES (c_gym, c_m, 1, 0, now() + interval '400 days') RETURNING id INTO v_c1;
    v_res := create_booking_atomic(c_m, v_slot, c_gym, false);
    v_bk := (v_res->>'booking_id')::uuid;
    UPDATE member_credits SET credits_used = credits_used - 1 WHERE id = v_c1;
    UPDATE bookings SET debited_credit_id = NULL, status = 'cancelled', cancelled_at = now() WHERE id = v_bk;
    v_res := create_booking_atomic(c_m, v_slot, c_gym, false, v_bk);   -- A : réactive et confirme (débit)
    v_err := NULL;
    BEGIN
      PERFORM waitlist_join_atomic(c_m, v_slot, c_gym, v_bk);          -- B : même id, créneau plein
    EXCEPTION WHEN OTHERS THEN
      v_err := SQLERRM;
    END;
    SELECT status || '|' || (debited_credit_id IS NOT NULL)::text INTO v_obt FROM bookings WHERE id = v_bk;
    v_exp := 'ERR:BOOKING_NOT_FOUND|confirmed|true'; v_obt := coalesce('ERR:' || v_err, 'no error') || '|' || v_obt;
    v_rel := v_rel || jsonb_build_object('cas','F1-g double appui : waitlist_join_atomic sur une réservation déjà confirmée : BOOKING_NOT_FOUND, reste confirmed avec sa trace','attendu',v_exp,'obtenu',v_obt,'ok',v_exp = v_obt,'rouge_avant',true);
  EXCEPTION WHEN OTHERS THEN
    v_rel := v_rel || jsonb_build_object('cas','F1-g erreur inattendue','attendu','aucune erreur','obtenu',SQLERRM,'ok',false,'rouge_avant',false);
  END;

  -- ACL : seul service_role exécute
  v_rel := v_rel || jsonb_build_object('cas', 'ACL create_booking_atomic', 'attendu', 'anon=false auth=false service=true',
    'obtenu', 'anon=' || has_function_privilege('anon', 'public.create_booking_atomic(uuid,uuid,uuid,boolean,uuid,boolean,boolean)', 'EXECUTE')
      || ' auth=' || has_function_privilege('authenticated', 'public.create_booking_atomic(uuid,uuid,uuid,boolean,uuid,boolean,boolean)', 'EXECUTE')
      || ' service=' || has_function_privilege('service_role', 'public.create_booking_atomic(uuid,uuid,uuid,boolean,uuid,boolean,boolean)', 'EXECUTE'));
  v_rel := v_rel || jsonb_build_object('cas', 'ACL promote_waitlist_atomic', 'attendu', 'anon=false auth=false service=true',
    'obtenu', 'anon=' || has_function_privilege('anon', 'public.promote_waitlist_atomic(uuid,boolean)', 'EXECUTE')
      || ' auth=' || has_function_privilege('authenticated', 'public.promote_waitlist_atomic(uuid,boolean)', 'EXECUTE')
      || ' service=' || has_function_privilege('service_role', 'public.promote_waitlist_atomic(uuid,boolean)', 'EXECUTE'));

  v_rel := v_rel || jsonb_build_object('cas', 'ACL waitlist_join_atomic', 'attendu', 'anon=false auth=false service=true',
    'obtenu', 'anon=' || has_function_privilege('anon', 'public.waitlist_join_atomic(uuid,uuid,uuid,uuid)', 'EXECUTE')
      || ' auth=' || has_function_privilege('authenticated', 'public.waitlist_join_atomic(uuid,uuid,uuid,uuid)', 'EXECUTE')
      || ' service=' || has_function_privilege('service_role', 'public.waitlist_join_atomic(uuid,uuid,uuid,uuid)', 'EXECUTE'));

  -- 'ok' des lignes ACL (attendu / obtenu au même format)
  SELECT jsonb_agg(CASE WHEN e ? 'ok' THEN e
                        ELSE e || jsonb_build_object('ok', (e->>'obtenu') = 'anon=false auth=false service=true')
                   END) INTO v_rel
  FROM jsonb_array_elements(v_rel) e;

  SELECT count(*) INTO v_ko FROM jsonb_array_elements(v_rel) e WHERE NOT (e->>'ok')::boolean;

  RAISE EXCEPTION 'RELEVE %', jsonb_build_object('ko', v_ko, 'releve', v_rel)::text;
END
$banc$;
