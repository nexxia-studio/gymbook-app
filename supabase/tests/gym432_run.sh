#!/bin/zsh
# GYM-432 lot 1 — lanceur du banc supabase/tests/gym432_cancel_booking_atomic.sql, STAGING UNIQUEMENT.
#
#   supabase/tests/gym432_run.sh                  # migration déjà appliquée sur le staging
#   supabase/tests/gym432_run.sh --avec-migration # joue supabase/migrations/20261221120000_gym432_cancel_booking_atomic.sql
#                                                 # DANS la transaction du banc (avant application)
#
# Tout se passe dans UNE transaction terminée par ROLLBACK : rien ne persiste, le registre des migrations n'est pas
# touché. Ce n'est PAS un déploiement. Le projet visé est forcé (workdir temporaire) : jamais le lien local, jamais
# la prod. Code de sortie : 0 = relevé sans KO, 1 = au moins un KO (rouge), 2 = erreur de lanceur, 3 = pas de relevé.
set -euo pipefail
STAGING_REF=buovgpokubrkejunmauq
PROD_REF=fcjupgvmjkqztxtwymdb
ROOT=${0:A:h:h:h}
MIG="$ROOT/supabase/migrations/20261221120000_gym432_cancel_booking_atomic.sql"
BANC="$ROOT/supabase/tests/gym432_cancel_booking_atomic.sql"

AVEC_MIG=0
case "${1:-}" in
  "") ;;
  --avec-migration) AVEC_MIG=1 ;;
  *) print -u2 "option inconnue : $1 (seule --avec-migration est acceptée)"; exit 2 ;;
esac

# Garde-fous avant toute connexion.
if [[ -n ${SUPABASE_PROJECT_ID:-} && $SUPABASE_PROJECT_ID != $STAGING_REF ]]; then
  print -u2 "SUPABASE_PROJECT_ID pointe sur un autre projet que le staging : arrêt."; exit 2
fi
[[ -f $BANC ]] || { print -u2 "banc absent : $BANC"; exit 2; }
if (( AVEC_MIG )); then
  [[ -f $MIG ]] || { print -u2 "migration absente : $MIG (l'option --avec-migration exige le fichier de la tâche 3)"; exit 2; }
  if grep -qiE '(^|[^[:alnum:]_])(start[[:space:]]+transaction|begin[[:space:]]+(work|transaction)|(commit|rollback)([[:space:]]+(work|transaction))?)[[:space:]]*;' "$MIG"; then
    print -u2 "la migration contient START TRANSACTION / BEGIN WORK|TRANSACTION / COMMIT / ROLLBACK : refus (le banc doit garder la main sur la transaction)."; exit 2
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
  if (( AVEC_MIG )); then
    print -r -- "-- ── $MIG"; cat "$MIG"; print
  fi
  cat "$BANC"
  print 'ROLLBACK;'
} > "$SQL"

# Le DO finit par RAISE EXCEPTION : le CLI sort en erreur, c'est le résultat attendu. On lit le relevé dans la sortie.
OUT=$(supabase db query --workdir "$WD" --linked --agent=no -o json -f "$SQL" 2>&1) || true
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
'
