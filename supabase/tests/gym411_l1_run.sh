#!/bin/zsh
# GYM-411 L1 — lanceur du banc supabase/tests/gym411_l1_gym_staff.sql, STAGING UNIQUEMENT.
#
#   supabase/tests/gym411_l1_run.sh                   # migrations déjà appliquées sur le staging
#   supabase/tests/gym411_l1_run.sh --avec-migrations # joue les 2 migrations du lot DANS la
#                                                     # transaction du banc (avant déploiement)
#
# Tout se passe dans UNE transaction terminée par ROLLBACK : rien ne persiste, le registre des
# migrations n'est pas touché. Ce n'est PAS un déploiement.
# Le projet visé est forcé (workdir temporaire) : jamais le lien local, jamais la prod.
set -euo pipefail
STAGING_REF=buovgpokubrkejunmauq
ROOT=${0:A:h:h:h}
MIG=(
  "$ROOT/supabase/migrations/20261215100000_gym411_create_gym_staff.sql"
  "$ROOT/supabase/migrations/20261215110000_gym411_restrict_f3_policies.sql"
)
WD=$(mktemp -d)
trap 'rm -rf "$WD"' EXIT
mkdir -p "$WD/supabase/.temp"
print -n $STAGING_REF > "$WD/supabase/.temp/project-ref"
SQL="$WD/banc.sql"

{
  print 'BEGIN;'
  # Relevé « avant » : ce que le gérant de référence Dopamine (admin-clone) voit de sa salle,
  # pris AVANT les migrations quand elles sont jouées ici. Comparé après dans le banc.
  if [[ ${1:-} == --avec-migrations ]]; then
    cat <<'SQL'
CREATE TEMP TABLE avant (t text, n bigint);
DO $$
DECLARE t text; v bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['bookings','payments','member_subscriptions','gym_plans','time_slots','profiles'] LOOP
    PERFORM set_config('request.jwt.claims', '{"sub":"beb4ab19-f932-4399-8d33-3981b8a3aec0","role":"authenticated"}', true);
    PERFORM set_config('role', 'authenticated', true);
    EXECUTE format('select count(*) from public.%I where gym_id = %L', t, 'a0000000-0000-0000-0000-0000000005ba') INTO v;
    PERFORM set_config('role', 'none', true);
    PERFORM set_config('request.jwt.claims', '', true);
    INSERT INTO avant VALUES (t, v);
  END LOOP;
END $$;
SQL
    for f in $MIG; do
      [[ -f $f ]] || { print -u2 "migration absente : $f"; exit 2; }
      print -r -- "-- ── $f"; cat "$f"; print
    done
  fi
  cat "$ROOT/supabase/tests/gym411_l1_gym_staff.sql"
  print 'ROLLBACK;'
} > "$SQL"

supabase db query --workdir "$WD" --linked --agent=no -o "${BANC_FORMAT:-table}" -f "$SQL"
