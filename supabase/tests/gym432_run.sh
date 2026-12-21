#!/bin/zsh
# GYM-432 lot 1 — lanceur du banc supabase/tests/gym432_cancel_booking_atomic.sql, STAGING UNIQUEMENT.
#
#   supabase/tests/gym432_run.sh                  # migration déjà appliquée sur le staging
#   supabase/tests/gym432_run.sh --avec-migration # joue supabase/migrations/20261221120000_gym432_cancel_booking_atomic.sql
#                                                 # DANS la transaction du banc (avant application)
#
# Tout se passe dans UNE transaction terminée par ROLLBACK : rien ne persiste, le registre des migrations n'est pas
# touché. Ce n'est PAS un déploiement. Le projet visé est forcé (workdir temporaire) : jamais le lien local, jamais
# la prod.
#   --attendu-avant : ajoute à la vérification finale « colonne bookings.credit_refunded_at absente » et « 0 fonction
#                     cancel_booking_atomic / refund_booking_credit » (à utiliser tant que la migration n'est PAS appliquée
#                     sur le staging ; sans l'option, aucun contrôle de présence, le lanceur reste utilisable après).
#   Combinable : --avec-migration --attendu-avant (la transaction est annulée, donc la colonne et les fonctions restent absentes).
# Codes de sortie : 0 = relevé sans KO, 1 = au moins un KO (rouge), 2 = erreur de lanceur (option, garde-fou, fichier),
#   3 = pas de relevé (le banc a levé FIXTURE / SENTINELLE ou la sortie est illisible),
#   4 = PERSISTANCE : la vérification faite en seconde connexion après le banc a trouvé des données restantes (lignes d4320000,
#       fonction gym432_boom, version de migration au registre, ou, avec --attendu-avant, colonne / fonctions présentes), ou est illisible.
set -euo pipefail
STAGING_REF=buovgpokubrkejunmauq
PROD_REF=fcjupgvmjkqztxtwymdb
ROOT=${0:A:h:h:h}
MIG="$ROOT/supabase/migrations/20261221120000_gym432_cancel_booking_atomic.sql"
BANC="$ROOT/supabase/tests/gym432_cancel_booking_atomic.sql"

AVEC_MIG=0
ATTENDU_AVANT=0
for opt in "$@"; do
  case "$opt" in
    --avec-migration) AVEC_MIG=1 ;;
    --attendu-avant) ATTENDU_AVANT=1 ;;
    *) print -u2 "option inconnue : $opt (acceptées : --avec-migration, --attendu-avant)"; exit 2 ;;
  esac
done

# Garde-fous avant toute connexion.
if [[ -n ${SUPABASE_PROJECT_ID:-} && $SUPABASE_PROJECT_ID != $STAGING_REF ]]; then
  print -u2 "SUPABASE_PROJECT_ID pointe sur un autre projet que le staging : arrêt."; exit 2
fi
[[ -f $BANC ]] || { print -u2 "banc absent : $BANC"; exit 2; }
if (( AVEC_MIG )); then
  [[ -f $MIG ]] || { print -u2 "migration absente : $MIG (l'option --avec-migration exige le fichier de la tâche 3)"; exit 2; }
  if grep -qiE '(^|[^[:alnum:]_])(start[[:space:]]+transaction|begin[[:space:]]+(work|transaction)|(commit|rollback|abort)([[:space:]]+(work|transaction))?)[[:space:]]*;|[[:space:]]and[[:space:]]+(no[[:space:]]+)?chain' "$MIG"; then
    print -u2 "la migration contient START TRANSACTION / BEGIN WORK|TRANSACTION / COMMIT / ROLLBACK / ABORT / AND CHAIN : refus (le banc doit garder la main sur la transaction)."; exit 2
  fi
fi
FILES=("$BANC"); (( AVEC_MIG )) && FILES+=("$MIG")
if grep -q "$PROD_REF" "${FILES[@]}"; then
  print -u2 "référence de la prod trouvée dans les fichiers à jouer : arrêt."; exit 2
fi

WD=$(mktemp -d)
trap 'rm -rf "$WD"' EXIT
mkdir -p "$WD/supabase/.temp"
print -n $STAGING_REF > "$WD/supabase/.temp/project-ref"
[[ $(<"$WD/supabase/.temp/project-ref") == $STAGING_REF ]] || { print -u2 "project-ref inattendu : arrêt."; exit 2; }
SQL="$WD/banc.sql"

{
  print 'BEGIN;'
  print "SET LOCAL gym432.tx = '1';"
  print "SET LOCAL lock_timeout = '5s';"
  print "SET LOCAL statement_timeout = '60s';"
  if (( AVEC_MIG )); then
    print -r -- "-- ── $MIG"; cat "$MIG"; print
  fi
  cat "$BANC"
  print 'ROLLBACK;'
} > "$SQL"

# Le DO finit par RAISE EXCEPTION : le CLI sort en erreur, c'est le résultat attendu. On lit le relevé dans la sortie.
OUT=$(supabase db query --workdir "$WD" --linked --agent=no -o json -f "$SQL" 2>&1) || true
RC=0
print -r -- "$OUT" | node -e '
const t = require("fs").readFileSync(0, "utf8");
const m = t.match(/RELEVE ([A-Za-z0-9+\/=]+)/);
if (!m) { console.error("Pas de relevé. Sortie brute :\n" + t); process.exit(3); }
const r = JSON.parse(Buffer.from(m[1], "base64").toString("utf8"));
console.log("RELEVE " + JSON.stringify(r));
console.log("");
for (const c of r.releve) console.log((c.ok ? "OK " : "KO ") + c.cas + "\n     attendu: " + c.attendu + "\n     obtenu : " + c.obtenu);
console.log("\n" + r.cas + " cas, " + r.ko + " KO");
process.exit(r.ko === 0 ? 0 : 1);
' || RC=$?

# Preuve de non-persistance : seconde connexion, lecture seule, après le banc.
CHK="$WD/verif.sql"
{
  print "select (select count(*) from public.bookings where id::text like 'd4320000-0000-0000-%' or slot_id::text like 'd4320000-0000-0000-%') as bookings,"
  print "       (select count(*) from public.time_slots where id::text like 'd4320000-0000-0000-%') as time_slots,"
  print "       (select count(*) from public.member_credits where id::text like 'd4320000-0000-0000-%') as member_credits,"
  print "       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'gym432_boom') as gym432_boom,"
  if (( ATTENDU_AVANT )); then
    print "       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = 'credit_refunded_at') as colonne_credit_refunded_at,"
    print "       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('cancel_booking_atomic', 'refund_booking_credit')) as fonctions_gym432,"
  fi
  if (( AVEC_MIG )); then
    print "       (select count(*) from supabase_migrations.schema_migrations where version = '20261221120000') as registre_20261221120000,"
  fi
  print "       (select max(version) from supabase_migrations.schema_migrations) as registre_max;"
} > "$CHK"
VOUT=$(supabase db query --workdir "$WD" --linked --agent=no -o json -f "$CHK" 2>&1) || true
print -r -- "$VOUT" | node -e '
const t = require("fs").readFileSync(0, "utf8");
const a = t.indexOf("["), b = t.lastIndexOf("]");
if (a < 0 || b < a) { console.error("PERSISTANCE: vérification illisible :\n" + t); process.exit(4); }
const r = JSON.parse(t.slice(a, b + 1))[0];
console.log("\nPERSISTANCE " + JSON.stringify(r));
const bad = Object.entries(r).filter(([k, v]) => k !== "registre_max" && Number(v) !== 0);
if (bad.length) { console.error("PERSISTANCE: reste de données après le banc : " + JSON.stringify(bad)); process.exit(4); }
' || exit 4
exit $RC
