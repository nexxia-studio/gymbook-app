#!/bin/zsh
# GYM-432 tâche 6 : lanceur du double appui HTTP réel (http_double_tap.mjs), STAGING UNIQUEMENT.
#   supabase/tests/gym432_concurrence/http_run.sh [--passes N] [chemin/.env.test]   (10 passes par défaut ; défaut : apps/dashboard/.env.test du worktree, sinon celui du checkout principal)
# Mêmes garde-fous que run.sh : cible staging forcée (workdir), témoins lus avant toute écriture, aucune autre session du harnais, verrou local
# (même dossier que run.sh : exclusion mutuelle), empreinte AVANT hors dépôt (même fichier), nettoyage + vérification finale par trap
# (lignes restantes, empreintes de r2, sessions, registre). Code 4 si la vérification échoue ; sinon code de http_double_tap.mjs.
set -uo pipefail
STAGING_REF=buovgpokubrkejunmauq; PROD_REF=fcjupgvmjkqztxtwymdb
DIR=${0:A:h}; ROOT=${DIR:h:h:h}
PASSES=10; ENVF=""
while (( $# )); do
  case "$1" in
    --passes) shift; [[ ${1:-} == <1-> ]] || { print -u2 "--passes attend un entier >= 1"; exit 2 }; PASSES=$1 ;;
    -*) print -u2 "option inconnue : $1 (acceptées : --passes N, chemin du fichier d'identifiants)"; exit 2 ;;
    *) ENVF=$1 ;;
  esac
  shift
done
[[ -n $ENVF ]] || ENVF=$ROOT/apps/dashboard/.env.test
[[ -f $ENVF ]] || ENVF=${ROOT:h}/gymbook-app/apps/dashboard/.env.test
[[ -f $ENVF ]] || { print -u2 "fichier d'identifiants introuvable"; exit 2 }
if [[ -n ${SUPABASE_PROJECT_ID:-} && $SUPABASE_PROJECT_ID != $STAGING_REF ]]; then print -u2 "SUPABASE_PROJECT_ID hors staging : arrêt."; exit 2; fi
if grep -q "$PROD_REF" $DIR/*.sql $DIR/http_double_tap.mjs; then print -u2 "référence de la prod trouvée dans les fichiers à jouer : arrêt."; exit 2; fi
WD=$(mktemp -d); mkdir -p "$WD/supabase/.temp"; print -n $STAGING_REF > "$WD/supabase/.temp/project-ref"
# Réseau sans IPv6 : la CLI a besoin de l'URL du pooler (IPv4), écrite par `supabase link` dans ce seul dossier temporaire.
supabase link --project-ref $STAGING_REF --workdir "$WD" </dev/null >/dev/null 2>&1 || { print -u2 "supabase link du staging refusé : arrêt."; exit 2 }
[[ $(<"$WD/supabase/.temp/project-ref") == $STAGING_REF ]] || { print -u2 "workdir hors staging après link : arrêt."; exit 2 }
TMP=/private/tmp; LOCKDIR="$TMP/gym432_concurrence.lock"; REF="$TMP/gym432_concurrence_avant.json"
dbq() { supabase db query --workdir "$WD" --linked --agent=no -o json -f "$1" 2>&1; }
json1() { node -e 'const t=require("fs").readFileSync(0,"utf8");const a=t.indexOf("["),b=t.lastIndexOf("]");if(a<0||b<a){console.error(t);process.exit(3)}console.log(JSON.stringify(JSON.parse(t.slice(a,b+1))[0][process.argv[1]]))' "$1"; }
ECRIT=0; FINI=0; LOCK=0; AVANT=""
verifier_final() {
  local raw apres; raw=$(dbq "$DIR/check.sql") || true
  apres=$(print -r -- "$raw" | json1 releve) || { print -u2 "relevé final illisible"; return 4 }
  AVANT_JSON=$AVANT APRES_JSON=$apres node -e '
const a=JSON.parse(process.env.AVANT_JSON),b=JSON.parse(process.env.APRES_JSON);let ko=false;
const restants=Object.entries(b.fx).filter(([,v])=>v!==0);
console.log("fin : lignes de fixture restantes "+JSON.stringify(b.fx));console.log("fin : sessions du harnais restantes "+JSON.stringify(b.sessions));
console.log("fin : r2 hors fixture = "+b.r2.nb_lots+" lot(s), "+b.r2.nb_reservations+" réservation(s), "+b.r2.nb_penalties+" pénalité(s), empreintes "+b.r2.fp_lots.slice(0,8)+" / "+b.r2.fp_reservations.slice(0,8)+" / "+b.r2.fp_profil.slice(0,8));
console.log("fin : registre max "+b.registre_max);
if(restants.length){console.error("ECHEC : lignes de fixture restantes "+JSON.stringify(restants));ko=true}
if(b.sessions.verrous!==0||b.sessions.requetes!==0){console.error("ECHEC : session du harnais active");ko=true}
for(const k of ["nb_lots","fp_lots","nb_reservations","fp_reservations","fp_profil","nb_penalties"])if(a.r2[k]!==b.r2[k]){console.error("ECHEC : r2."+k+" a changé");ko=true}
if(a.registre_max!==b.registre_max){console.error("ECHEC : registre modifié");ko=true}
process.exit(ko?4:0)'
}
nettoyer() { dbq "$DIR/clean.sql" > "$WD/clean.out"; local rc=$?; (( rc == 0 )) || { print -u2 "nettoyage en échec :"; cat "$WD/clean.out" >&2; return 4 } }
sortie() {
  local rc=$?; trap - EXIT; trap '' INT TERM HUP
  if (( ECRIT && ! FINI )); then
    print -u2 "nettoyage des fixtures (trap)…"
    if nettoyer && verifier_final; then FINI=1; rm -- "$REF" 2>/dev/null; else print -u2 "ATTENTION : relancer run.sh --clean (référence AVANT conservée : $REF)"; rc=4; fi
  fi
  (( LOCK )) && rmdir "$LOCKDIR" 2>/dev/null
  rm -r "$WD" 2>/dev/null; exit $rc
}
trap sortie EXIT; trap 'exit 130' INT; trap 'exit 143' TERM; trap 'exit 129' HUP
if mkdir "$LOCKDIR" 2>/dev/null; then LOCK=1; else print -u2 "un autre lancement est en cours (dossier $LOCKDIR). S'il n'y en a aucun, supprimer ce dossier (rmdir) : arrêt."; exit 2; fi
RAW=$(dbq "$DIR/check.sql") || true
COURANT=$(print -r -- "$RAW" | json1 releve) || { print -u2 "relevé initial illisible"; exit 2 }
print -r -- "$COURANT" | node -e '
const r=JSON.parse(require("fs").readFileSync(0,"utf8"));const c=r.cible;
if(c.db!=="postgres"||c.salle!==1||c.r2!==1||c.activites!==2){console.error("TÉMOINS DU STAGING NON RETROUVÉS : arrêt avant toute écriture.");process.exit(2)}
if(r.sessions.verrous!==0||r.sessions.requetes!==0){console.error("UNE AUTRE SESSION DU HARNAIS EST ACTIVE : arrêt.");process.exit(2)}
console.log("cible : témoins du staging retrouvés ; registre max "+r.registre_max)' || exit 2
if [[ -f $REF ]]; then AVANT=$(<"$REF"); print "avant : référence d'un lancement précédent ($REF) : l'état courant sera comparé à elle"; else AVANT=$COURANT; print -r -- "$AVANT" > "$REF"; fi
print -r -- "$AVANT" | node -e '
const r=JSON.parse(require("fs").readFileSync(0,"utf8"));
console.log("avant : r2 hors fixture = "+r.r2.nb_lots+" lot(s), "+r.r2.nb_reservations+" réservation(s), "+r.r2.nb_penalties+" pénalité(s), empreintes "+r.r2.fp_lots.slice(0,8)+" / "+r.r2.fp_reservations.slice(0,8)+" / "+r.r2.fp_profil.slice(0,8))' || exit 2
ECRIT=1
WD=$WD DIR=$DIR GYM432_TMP=$WD node --env-file="$ENVF" "$DIR/http_double_tap.mjs" --passes $PASSES
RC=$?
nettoyer && verifier_final && FINI=1
(( FINI )) || exit 4
rm -- "$REF" 2>/dev/null
exit $RC
