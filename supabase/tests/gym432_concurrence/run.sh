#!/bin/zsh
# GYM-432 lot 1 — harnais de concurrence à DEUX connexions réelles, STAGING UNIQUEMENT (buovgpokubrkejunmauq).
#
#   supabase/tests/gym432_concurrence/run.sh                      # tous les scénarios, « avant » puis « après »
#   supabase/tests/gym432_concurrence/run.sh --scenario a_avant   # un ou plusieurs scénarios (option répétable)
#   supabase/tests/gym432_concurrence/run.sh --liste              # liste des scénarios
#   supabase/tests/gym432_concurrence/run.sh --clean              # supprime les fixtures (idempotent) et vérifie, sans rien jouer d'autre
#
# DIFFÉRENCE AVEC gym432_run.sh (tâche 1) : les fixtures sont COMMITÉES sur le staging (sinon la seconde connexion ne les voit
# pas), puis supprimées. Elles sont créées par fixtures.sql (INSERT seulement, UUID d4320000-0000-00c0-…, aucune ligne existante
# modifiée) et supprimées par clean.sql (idempotent), jouée avant chaque scénario, à la fin, par --clean, et par le trap (EXIT, INT, TERM).
#
# Chaque session est UNE requête `supabase db query --linked -f` (une connexion, une transaction implicite fermée par COMMIT).
# S1 pose un verrou de session (marqueur 43200001), S2 s'y cale et attend 1 s : l'ordre est forcé par le serveur, pas par le
# démarrage des processus. Un moniteur (3e connexion, lecture seule) relève les sessions en attente de verrou (pg_locks).
#
# Garde-fous (exigés par Antoine) :
#  1. avant TOUTE écriture : SUPABASE_PROJECT_ID différent refusé, mention de la prod dans les fichiers refusée, workdir forcé
#     (project-ref = staging), lignes témoins du staging lues (salle Clone, r2, deux activités). Arrêt sinon.
#  2. fixtures à UUID fixes ; check.sql final compte les lignes restantes (bookings par id ET slot_id, time_slots, member_credits,
#     penalties) : code 4 si ce n'est pas 0.
#  3. credits_used de chaque lot de r2 HORS fixture (empreinte md5), nombre et statuts de ses réservations HORS fixture :
#     relevés avant et après, code 4 s'ils diffèrent. Aucun UUID de vrai membre ni de vrai lot n'est affiché.
#
# Exclusion et reprise (relecture du security-auditor) :
#  - un seul run.sh à la fois : dossier de verrou $TMPDIR/gym432_concurrence.lock (mkdir), libéré par le trap ; au démarrage, refus si une
#    session serveur tient les verrous 43200000/43200001 ou exécute une requête du harnais (repère d4320000-0000-00c0 en tête de requête) ;
#  - les sessions d'écriture prennent le verrou partagé 43200000 ; clean.sql prend le même en exclusif : il attend les sessions orphelines ;
#  - l'empreinte AVANT est écrite hors dépôt ($TMPDIR/gym432_concurrence_avant.json) et gardée jusqu'à un nettoyage final RÉUSSI : un
#    relancement ou --clean compare à ce vrai « avant » ;
#  - trap EXIT INT TERM HUP : arrête les sessions (kill, wait), nettoie, vérifie (lignes, empreintes, sessions), code 4 si échec ; signaux
#    ignorés pendant l'arrêt.
# Codes de sortie : 0 = tout comme attendu (« avant » : défaut reproduit ; « après » : conforme),
#   1 = au moins un « après » non conforme (rouge attendu tant que la migration n'est pas appliquée),
#   5 = au moins un « avant » dont le défaut n'est PAS reproduit (le banc ne détecte pas),
#   6 = une sonde (sonde_blocage, sonde_deadlock : fonctions déjà déployées) est KO : le harnais ne prouve pas deux connexions concurrentes,
#   2 = erreur de lanceur (option, garde-fou, fichier), 3 = sortie de session illisible,
#   4 = PERSISTANCE : fixtures restantes, empreintes de r2 différentes, ou nettoyage/relevé en échec.
set -uo pipefail
STAGING_REF=buovgpokubrkejunmauq
PROD_REF=fcjupgvmjkqztxtwymdb
DIR=${0:A:h}
SCENARIOS=(sonde_blocage sonde_deadlock a_avant b_avant c1_avant c2_avant a_apres b_apres_o1 b_apres_o2 c1_apres_o1 c1_apres_o2 c2_apres_o1 c2_apres_o2 c2_deadlock)

MODE_CLEAN=0
CHOIX=()
while (( $# )); do
  case "$1" in
    --clean) MODE_CLEAN=1 ;;
    --liste) print -l $SCENARIOS; exit 0 ;;
    --scenario) shift; [[ $# -gt 0 && ${SCENARIOS[(Ie)$1]} -gt 0 ]] || { print -u2 "scénario inconnu ou manquant (voir --liste)"; exit 2 }; CHOIX+=("$1") ;;
    *) print -u2 "option inconnue : $1 (acceptées : --clean, --liste, --scenario <nom>)"; exit 2 ;;
  esac
  shift
done
(( ${#CHOIX} )) && SCENARIOS=($CHOIX)

# ── Garde-fou 1a : avant toute connexion.
if [[ -n ${SUPABASE_PROJECT_ID:-} && $SUPABASE_PROJECT_ID != $STAGING_REF ]]; then
  print -u2 "SUPABASE_PROJECT_ID pointe sur un autre projet que le staging : arrêt."; exit 2
fi
for f in $DIR/*.sql $DIR/releve.mjs; do
  [[ -f $f ]] || { print -u2 "fichier absent : $f"; exit 2 }
done
if grep -q "$PROD_REF" $DIR/*.sql $DIR/releve.mjs; then
  print -u2 "référence de la prod trouvée dans les fichiers à jouer : arrêt."; exit 2
fi
for f in _lib _fin fixtures clean check monitor c2_deadlock_rejeu ${^SCENARIOS}_s1 ${^SCENARIOS}_s2; do
  [[ -f $DIR/$f.sql ]] || { print -u2 "fichier absent : $f.sql"; exit 2 }
done

# Workdir forcé : jamais le lien local (supabase/.temp du dépôt), jamais la prod.
WD=$(mktemp -d)
mkdir -p "$WD/supabase/.temp"
print -n $STAGING_REF > "$WD/supabase/.temp/project-ref"
[[ $(<"$WD/supabase/.temp/project-ref") == $STAGING_REF ]] || { print -u2 "project-ref inattendu : arrêt."; exit 2 }

dbq() { supabase db query --workdir "$WD" --linked --agent=no -o json -f "$1" 2>&1; }
# Extrait la première ligne JSON d'une sortie de CLI (le tableau, sans le bruit « Using workdir… »).
json1() { node -e '
const t = require("fs").readFileSync(0, "utf8");
const a = t.indexOf("["), b = t.lastIndexOf("]");
if (a < 0 || b < a) { console.error(t); process.exit(3); }
const r = JSON.parse(t.slice(a, b + 1))[0];
console.log(JSON.stringify(r[process.argv[1]]));' "$1"; }

ECRITURES_POSSIBLES=0
NETTOYE_FINAL=0
LOCK_PRIS=0
BG_PIDS=()   # pid de S1, S2 et du moniteur du scénario en cours (hors de jouer, pour que le trap puisse les arrêter)
# Verrou local (un seul run.sh à la fois sur cette machine) et empreinte AVANT conservée hors dépôt jusqu'à un nettoyage final réussi.
TMP=/private/tmp   # en dur : http_run.sh et run.sh s'excluent quelle que soit la valeur de TMPDIR
LOCKDIR="$TMP/gym432_concurrence.lock"
REF="$TMP/gym432_concurrence_avant.json"
sortie() {
  local rc=$?
  trap - EXIT
  trap '' INT TERM HUP   # pendant l'arrêt et le nettoyage : on ne se laisse pas interrompre
  # 1. arrêter les sessions encore vivantes : un verrou tenu ferait échouer le nettoyage
  if (( ${#BG_PIDS} )); then
    kill $BG_PIDS 2>/dev/null
    wait $BG_PIDS 2>/dev/null
    BG_PIDS=()
  fi
  # 2. nettoyer (attend les sessions serveur orphelines, voir clean.sql), puis vérifier (lignes restantes ET empreintes de r2 comparées
  #    à AVANT, plus aucune session du harnais) ; NETTOYE_FINAL seulement si tout est bon
  if (( ECRITURES_POSSIBLES && ! NETTOYE_FINAL )); then
    print -u2 "nettoyage des fixtures (trap)…"
    if nettoyer && verifier_final; then NETTOYE_FINAL=1; rm -- "$REF" 2>/dev/null; else
      print -u2 "ATTENTION : nettoyage ou vérification en échec, relancer run.sh --clean (référence AVANT conservée : $REF)"
      rc=4
    fi
  fi
  (( LOCK_PRIS )) && rmdir "$LOCKDIR" 2>/dev/null
  rm -r "$WD" 2>/dev/null
  exit $rc
}
trap sortie EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

# Exclusion entre deux lancements (même machine) : un dossier de verrou, libéré par le trap.
if mkdir "$LOCKDIR" 2>/dev/null; then LOCK_PRIS=1; else
  print -u2 "un autre lancement est en cours (dossier $LOCKDIR). S'il n'y en a aucun, supprimer ce dossier (rmdir) : arrêt."; exit 2
fi

# ── Garde-fou 1b : témoins du staging et absence de toute autre session du harnais, en lecture seule, avant toute écriture.
RAW=$(dbq "$DIR/check.sql") || true
COURANT=$(print -r -- "$RAW" | json1 releve) || { print -u2 "relevé initial illisible :\n$RAW"; exit 2 }
print -r -- "$COURANT" | node -e '
const r = JSON.parse(require("fs").readFileSync(0, "utf8"));
const c = r.cible;
if (c.db !== "postgres" || c.salle !== 1 || c.r2 !== 1 || c.activites !== 2) { console.error("TÉMOINS DU STAGING NON RETROUVÉS " + JSON.stringify(c) + " : arrêt avant toute écriture."); process.exit(2); }
if (r.sessions.verrous !== 0 || r.sessions.requetes !== 0) { console.error("UNE AUTRE SESSION DU HARNAIS EST ACTIVE sur le serveur " + JSON.stringify(r.sessions) + " : arrêt avant toute écriture (attendre sa fin)."); process.exit(2); }
console.log("cible : témoins du staging retrouvés (salle Clone, r2, 2 activités) ; registre max " + r.registre_max + " ; aucune autre session du harnais");
' || exit 2
# Référence AVANT : celle d'un lancement précédent interrompu si elle existe (le vrai « avant »), sinon l'état courant, écrit hors dépôt.
if [[ -f $REF ]]; then
  AVANT=$(<"$REF")
  print "avant : référence d'un lancement précédent ($REF) : l'état courant sera comparé à elle"
elif (( MODE_CLEAN )); then
  AVANT=$COURANT
  print "avant : AUCUNE référence antérieure : --clean compare à l'état courant (le vrai « avant » est perdu)"
else
  AVANT=$COURANT
  print -r -- "$AVANT" > "$REF"
fi
print -r -- "$AVANT" | node -e '
const r = JSON.parse(require("fs").readFileSync(0, "utf8"));
console.log("avant : r2 hors fixture = " + r.r2.nb_lots + " lot(s), " + r.r2.nb_reservations + " réservation(s), " + r.r2.nb_penalties + " pénalité(s), empreintes " + r.r2.fp_lots.slice(0, 8) + " / " + r.r2.fp_reservations.slice(0, 8) + " / " + r.r2.fp_profil.slice(0, 8));
' || exit 2

# ── Garde-fou 2 et 3 : nettoyage final, relevé final.
verifier_final() {
  local raw apres rc=0
  raw=$(dbq "$DIR/check.sql") || true
  apres=$(print -r -- "$raw" | json1 releve) || { print -u2 "relevé final illisible :\n$raw"; return 4 }
  AVANT_JSON=$AVANT APRES_JSON=$apres node -e '
const a = JSON.parse(process.env.AVANT_JSON), b = JSON.parse(process.env.APRES_JSON);
const restants = Object.entries(b.fx).filter(([, v]) => v !== 0);
const sess = b.sessions;
console.log("fin : lignes de fixture restantes " + JSON.stringify(b.fx));
console.log("fin : sessions du harnais restantes " + JSON.stringify(sess));
console.log("fin : r2 hors fixture = " + b.r2.nb_lots + " lot(s), " + b.r2.nb_reservations + " réservation(s), " + b.r2.nb_penalties + " pénalité(s), empreintes " + b.r2.fp_lots.slice(0, 8) + " / " + b.r2.fp_reservations.slice(0, 8) + " / " + b.r2.fp_profil.slice(0, 8));
console.log("fin : registre max " + b.registre_max);
let ko = false;
if (restants.length) { console.error("ECHEC : il reste des lignes de fixture " + JSON.stringify(restants)); ko = true; }
if (sess.verrous !== 0 || sess.requetes !== 0) { console.error("ECHEC : une autre session du harnais est encore active " + JSON.stringify(sess)); ko = true; }
for (const k of ["nb_lots", "fp_lots", "nb_reservations", "fp_reservations", "fp_profil", "nb_penalties"]) if (a.r2[k] !== b.r2[k]) { console.error("ECHEC : r2." + k + " a changé (avant " + String(a.r2[k]).slice(0, 8) + ", après " + String(b.r2[k]).slice(0, 8) + ")"); ko = true; }
if (a.registre_max !== b.registre_max) { console.error("ECHEC : registre des migrations modifié"); ko = true; }
process.exit(ko ? 4 : 0);' || rc=4
  return $rc
}

nettoyer() {
  dbq "$DIR/clean.sql" > "$WD/clean.out"
  local rc=$?
  (( rc == 0 )) || { print -u2 "nettoyage en échec (rc $rc) :"; cat "$WD/clean.out" >&2; return 4 }
}

ECRITURES_POSSIBLES=1   # armé seulement une fois nettoyer et verifier_final définies

if (( MODE_CLEAN )); then
  nettoyer && verifier_final || exit 4
  NETTOYE_FINAL=1
  rm -- "$REF" 2>/dev/null
  exit 0
fi

# ── Scénarios.
RC_APRES=0; RC_AVANT=0; RC_LECT=0; RC_SONDE=0; RC_FIX=0
jouer() {
  local sc=$1 base=$1 dos="$WD/$1"
  mkdir -p "$dos"
  print "════ $sc ════"
  # Remise à zéro : clean puis fixtures dans UNE requête (transaction : rien n'est écrit si un contrôle échoue).
  cat "$DIR/clean.sql" "$DIR/fixtures.sql" > "$dos/reset.sql"
  local out; out=$(dbq "$dos/reset.sql"); local rc=$?
  if (( rc != 0 )) || [[ $out != *"fixtures posees"* ]]; then print -u2 "FIXTURES en échec (rc $rc) :\n$out"; return 4; fi
  # Fichiers de session : prélude + scénario + sortie.
  local s1 s2
  s1=${sc}_s1; s2=${sc}_s2
  [[ -f $DIR/$s1.sql && -f $DIR/$s2.sql ]] || { print -u2 "fichiers de session absents : $s1 / $s2"; return 2 }
  cat "$DIR/_lib.sql" "$DIR/$s1.sql" "$DIR/_fin.sql" > "$dos/s1.sql"
  cat "$DIR/_lib.sql" "$DIR/$s2.sql" "$DIR/_fin.sql" > "$dos/s2.sql"
  # S1, S2 et le moniteur partent en parallèle ; S2 et le moniteur se calent sur le marqueur de S1.
  supabase db query --workdir "$WD" --linked --agent=no -o json -f "$dos/s1.sql" > "$dos/s1.out" 2>&1 & BG_PIDS+=($!); local p1=$!
  supabase db query --workdir "$WD" --linked --agent=no -o json -f "$dos/s2.sql" > "$dos/s2.out" 2>&1 & BG_PIDS+=($!); local p2=$!
  supabase db query --workdir "$WD" --linked --agent=no -o json -f "$DIR/monitor.sql" > "$dos/mon.out" 2>&1 & BG_PIDS+=($!); local p3=$!
  wait $p1 $p2 $p3
  BG_PIDS=()
  if [[ $sc == c2_deadlock ]]; then
    # Une des deux sessions a été annulée en 40P01 : cancel-booking rejoue l'appel UNE fois. Le harnais fait de même.
    cat "$DIR/_lib.sql" "$DIR/c2_deadlock_rejeu.sql" "$DIR/_fin.sql" > "$dos/rejeu.sql"
    dbq "$dos/rejeu.sql" > "$dos/rejeu.out"
  fi
  dbq "$DIR/check.sql" > "$dos/etat.out"
  # check.sql rend {releve:…} ; releve.mjs lit .releve
  node "$DIR/releve.mjs" "$sc" "$dos"
  return $?
}

for sc in $SCENARIOS; do
  jouer $sc; rc=$?
  case $rc in
    0) ;;
    1) RC_APRES=1 ;;
    5) RC_AVANT=5 ;;
    6) RC_SONDE=6 ;;
    4) RC_FIX=4 ;;
    3) RC_LECT=3 ;;
    *) print -u2 "scénario $sc : erreur de lanceur (rc $rc)"; RC_LECT=2 ;;
  esac
done

# ── Nettoyage final et vérification (code 4 prioritaire).
(( RC_FIX )) && print -u2 "au moins un scénario n'a pas pu poser ses fixtures (code 4)"
nettoyer && verifier_final && NETTOYE_FINAL=1
(( NETTOYE_FINAL )) || exit 4
rm -- "$REF" 2>/dev/null
(( RC_FIX )) && exit 4
(( RC_LECT )) && exit $RC_LECT
(( RC_SONDE )) && exit $RC_SONDE
(( RC_AVANT )) && exit $RC_AVANT
exit $RC_APRES
