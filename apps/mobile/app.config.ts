// GYM-258 — VARIANTE D'APPLICATION.
//
// `EXPO_PUBLIC_APP_VARIANT=staging` (posé par le profil EAS "preview-staging") produit une
// app iOS/Android DISTINCTE — bundle, nom, scheme et icône propres — depuis le MÊME code
// source, pointée sur le Supabase de staging et le clone Dopamine.
//
// ⚠️ RÈGLE DE CE FICHIER : sans la variable, l'objet résolu doit être STRICTEMENT celui
// d'avant ce lot. C'est pourquoi la configuration Dopamine reste écrite telle quelle, d'un
// seul tenant, et que la variante l'ALTÈRE ensuite dans un bloc isolé — plutôt que de
// truffer chaque champ de ternaires, où une faute de frappe changerait la build de
// production sans que personne ne le voie. L'ordre des clés est préservé au passage, donc
// `npx expo config --json` sans variante rend un diff vide (prouvé en PR).
const variant = process.env.EXPO_PUBLIC_APP_VARIANT
const isStaging = variant === 'staging'
// 🔴 LA VARIANTE RÉPOND À UNE SEULE QUESTION : QUELLE APP BÂTIT-ON ?
//   (absente) → Dopamine Performance Club  · be.dopamineclub.app
//   'staging' → Viniz Staging              · app.viniz.staging
//   'viniz'   → Viniz                      · app.viniz
//
// ⚠️ ELLE NE DIT PAS L'ENVIRONNEMENT, et c'est pourquoi cette valeur ne s'appelle PAS
// « production ». La build de production de Dopamine ne pose AUCUNE variante : lire
// `EXPO_PUBLIC_APP_VARIANT=production` dans eas.json ferait naturellement penser qu'elle
// la décrit, alors qu'elle décrirait une AUTRE app. L'environnement est déjà porté par le
// nom du profil et par `distribution` — le doubler ici n'ajouterait que l'ambiguïté.
const isViniz = variant === 'viniz'

// GYM-324 — Options du plugin expo-notifications. Déclarées ici parce que le bloc
// `isViniz` les altère (cf. plus bas) : `plugins[]` est commun aux trois variantes, et
// c'est la seule façon d'y faire varier UNE valeur sans réécrire le tableau.
// ⚠️ LES VALEURS SONT CELLES DE DOPAMINE, INCHANGÉES — l'objet résolu sans variante est
// identique à l'octet (prouvé par `expo config --json`, diff vide).
const notificationOptions = {
  icon: './assets/notification-icon.png',
  color: '#C8F000',
}

const config = {
  expo: {
    name: 'Dopamine',
    slug: 'dopamine',
    // GYM — version marketing (CFBundleShortVersionString). 1.0.0, 1.0.1 puis 1.0.2 sont
    // publiées sur l'App Store : leur train est fermé aux nouvelles soumissions
    // (ITMS-90186) et toute build doit porter une version supérieure (ITMS-90062). Le
    // build 15 est parti en 1.0.1 et a été rejeté pour cette raison, comme le build 14 la
    // semaine d'avant.
    //
    // 1.0.3 — build 19, ouvert après approbation et publication du build 18 (train 1.0.2
    // fermé). Incrément PATCH : GYM-229 (plus de ligne coach vide sur les créneaux Open
    // Gym) et GYM-224 (numéro de badge d'accès dans le hero de /profile) — deux
    // ajustements d'affichage, aucune fonctionnalité nouvelle côté membre.
    //
    // 1.0.4 — build 20, ouvert après approbation du build 19 par Apple le 17/08 (train
    // 1.0.3 fermé). Incrément PATCH : GYM-228 volet 5 (les créneaux Open Gym d'une même
    // journée regroupés en une carte unique sur /accueil et /planning) et GYM-239 (minimum
    // ramené à 8 caractères, aligné sur la politique serveur, et espaces de bordure rognées
    // à la saisie du mot de passe).
    //
    // 1.0.5 — build 21. ⚠️ OUVERT ALORS QUE LE BUILD 20 EST ENCORE EN REVIEW, et c'est
    // délibéré : le train 1.0.4 sera fermé à son approbation, donc attendre ne changerait
    // pas le numéro à poser ici — cela ne ferait que retarder le build. Le seul risque
    // serait un REJET du build 20 : 1.0.4 resterait alors libre, et 1.0.5 sauterait
    // simplement un numéro. Sauter un numéro n'a aucune conséquence côté App Store ; le
    // réutiliser après publication en a une (ITMS-90186 / ITMS-90062).
    // Incrément PATCH : GYM-241 (icônes Dopamine, écran de démarrage noir, logo dans
    // l'animation d'accueil), GYM-242 (horizon de planning réglable à 30 jours, filtres en
    // feuille modale, carte Open Gym annonçant des créneaux et non une somme de places),
    // GYM-93 (frontières de semaine sur le fuseau de la salle, heure juste dans les
    // rappels) et GYM-240 (rejets réseau capturés au lieu d'alerter Sentry pour rien).
    //
    // 1.0.6 — train 1.0.5 FERMÉ : son build 22 est publié sur l'App Store ET sur le Play
    // Store (confirmé le 26/08). Le numéro de version doit donc être supérieur
    // (ITMS-90186 / ITMS-90062) — contrairement à l'ouverture de 1.0.5, il n'y a ici
    // aucune incertitude à arbitrer.
    //
    // ⚠️ AUCUN NUMÉRO DE BUILD N'EST ANNONCÉ ICI, et c'est délibéré : le bloc 1.0.5
    // annonçait « build 21 », le train est finalement parti en 22. L'autoIncrement d'EAS
    // décide, pas ce commentaire — écrire une prévision revient à inscrire une valeur qui
    // sera fausse et que personne ne viendra corriger.
    //
    // Incrément PATCH — aucune fonctionnalité nouvelle côté membre : ce train est
    // entièrement consacré à l'OBSERVABILITÉ et à trois défauts constatés en test, à trois
    // semaines de l'ouverture de Dopamine. Ce qu'il apporte :
    //  · GYM-269 — fin des déconnexions inexpliquées téléphone verrouillé. Le jeton de
    //    session est réécrit en AFTER_FIRST_UNLOCK ; l'entrée existante est SUPPRIMÉE puis
    //    recréée, sans quoi la migration n'aurait touché aucun membre déjà connecté.
    //  · GYM-270 — erreurs des Edge Functions enfin lisibles (le code métier était dans un
    //    corps que supabase-js ne lit pas), refus normaux retirés de Sentry, et message
    //    « Pas de connexion » sur Réserver ET Annuler — deux boutons qui ne faisaient
    //    RIEN hors ligne.
    //  · GYM-271 — source maps Sentry : une stacktrace désigne un fichier et une ligne, au
    //    lieu de `main.jsbundle:110664`.
    //  · GYM-272 — capture des écrans. L'autocapture n'avait JAMAIS fonctionné (le hook de
    //    navigation de PostHog est monté au-dessus du navigateur d'Expo Router) : zéro
    //    $screen en trente jours.
    //  · GYM-273 — événements métier : paiement, connexion, liste d'attente, et
    //    booking_failed avec son code. `gym_id` en super-propriété — l'ajouter plus tard
    //    ne rattraperait jamais l'historique.
    //  · GYM-277 — les événements portent leur environnement (staging / production), pour
    //    que le banc d'essai ne pollue pas les chiffres de la salle.
    //
    // ⚠️ RIEN DE TOUT CELA N'EST VISIBLE À L'ÉCRAN, à trois exceptions près : les deux
    // messages hors ligne et l'absence de déconnexions intempestives. C'est un train de
    // diagnostic — il est publié maintenant parce que l'historique d'usage des premières
    // semaines ne se rattrape pas.
    //
    // 1.1.0 — PREMIER SAUT MINOR. 🔴 LA 1.0.6 N'A JAMAIS ÉTÉ SOUMISE : elle est restée en
    // BROUILLON chez Apple, et un brouillon ne ferme pas de train. Son numéro de version
    // marketing n'est donc PAS consommé — ITMS-90186 / ITMS-90062 ne s'appliquent qu'aux
    // versions effectivement PUBLIÉES. Rien n'obligeait à passer par 1.0.7 : le numéro
    // était libre, et c'est la seule raison pour laquelle ce saut ne coûte rien.
    //
    // ⚠️ NE PAS LIRE CE BLOC COMME UN PRÉCÉDENT. Sauter des numéros ne se décide que
    // lorsque le train précédent est resté non publié. Dès que la 1.1.0 sera sur l'App
    // Store, la règle des blocs 1.0.3 → 1.0.6 reprend telle quelle : incrément strict
    // au-dessus du train fermé.
    //
    // POURQUOI MINOR ET NON PATCH. Le bloc 1.0.6 décrit un train de diagnostic, invisible à
    // l'écran. Celui-ci est l'exact inverse : c'est le passage de l'app Dopamine à une app
    // WHITE-LABEL, et un membre voit la différence dès le premier écran.
    //  · GYM-102 — le socle multi-salles : résolveur de salle, écran « trouver sa salle »,
    //    plafond membres côté Edge, et le mode DÉCLARÉ plutôt que déduit (cf. le bloc de
    //    `extra.gymMode` plus bas, qui est né de ce lot).
    //  · GYM-286 / GYM-290 — le DESIGN SYSTEM PAR SALLE. Les couleurs ne sont plus des
    //    constantes Dopamine dispersées dans les écrans : elles passent par des jetons
    //    sémantiques (74 fichiers migrés) alimentés par la salle, et le garde-fou de
    //    lisibilité tranche sur un contraste MESURÉ, non sur une teinte devinée.
    //  · GYM-288 / GYM-291 / GYM-292 / GYM-293 / GYM-300 / GYM-301 — le MULTI-SALLES côté
    //    membre : adhésion à plusieurs salles, écran de choix, changement de salle, sortie
    //    « ce n'est pas ma salle », et l'inscription multi rouverte parce que le
    //    rattachement existe enfin.
    //  · GYM-297 / GYM-302 / GYM-303 — le nom et le logo d'un client cessent d'être des
    //    constantes ; /reset-password était brandée Dopamine POUR TOUT LE MONDE.
    //  · GYM-313 / GYM-318 — le PARCOURS DE RESET réparé de bout en bout : le lien finit
    //    sur la page qui sait le terminer, et le slug vient du choix local et non du repli
    //    de build.
    //
    // ⚠️ DEUX ITEMS DU LOT NE TOUCHENT PAS CE BINAIRE, et autant le savoir avant d'en
    // chercher la trace ici : GYM-308 (toute salle créée en self-serve naissait à 0 % de
    // TVA) et GYM-305 / GYM-215 (upload du logo de salle) sont ENTIÈREMENT côté cockpit —
    // zéro fichier sous apps/mobile. Ils pèsent dans l'ampleur du lot, pas dans cette build.
    //
    // 🔴 LE BUILD 23, LUI, EST BEL ET BIEN TÉLÉVERSÉ SUR APP STORE CONNECT. C'est la
    // distinction que ce saut rend facile à manquer : la VERSION MARKETING était libre, le
    // NUMÉRO DE BUILD ne l'est pas. Le prochain doit être ≥ 24, sinon Apple refuse le
    // téléversement. Ce n'est pas une déduction — le compteur a été LU avant ce commit
    // (`eas build:version:get --platform ios --profile production` → 23), et il concorde
    // avec le binaire déposé chez Apple. Conformément au bloc 1.0.6 ci-dessus, AUCUN numéro
    // de build n'est annoncé ici : seul le PLANCHER l'est.
    //
    // Le buildNumber, lui, n'est PAS déclaré ici : eas.json le gère
    // (appVersionSource "remote" + autoIncrement).
    //
    // 🔴 CETTE VERSION EST CELLE DE DOPAMINE, ET D'ELLE SEULE. Depuis la variante `viniz`,
    // ce champ n'est plus la version « de l'app » : c'est la version d'UNE des trois. Viniz
    // pose la sienne dans son bloc, en bas de fichier — elle repart de 1.0.0, parce qu'une
    // app neuve sur l'App Store n'hérite pas de l'historique d'une autre.
    //
    // 1.2.0 — SECOND SAUT MINOR. Incrément MINOR et non PATCH, au même critère que le bloc
    // précédent : ce train change ce qu'un membre FAIT, pas seulement ce que l'app
    // enregistre. Deux écrans nouveaux se mettent en travers de son chemin, et les
    // notifications Android existent pour la première fois.
    //  · GYM-330 — ÉCRAN D'ACCEPTATION DES CONDITIONS, bloquant à la connexion. Il enveloppe
    //    `<Slot />` : tant que le consentement manque, aucune route n'est montée. C'est aussi
    //    ce train qui porte LEGAL_VERSION 2.0, donc TOUS les membres le voient une fois.
    //  · GYM-336 — CASE D'EXÉCUTION ANTICIPÉE à l'achat, avec sa preuve horodatée côté
    //    serveur. Taper une formule n'ouvre plus Mollie directement.
    //  · GYM-338 — `claim_app_gym` : la porte de remplacement du heal de rattachement, que
    //    le trigger durci du même lot interdit désormais au client. ⚠️ C'EST LA RAISON POUR
    //    LAQUELLE CE TRAIN NE PEUT PAS ATTENDRE : entre le déploiement de GYM-338 et la
    //    publication de cette version, tout inscrit Apple/Google reste sans salle, et c'est
    //    un filet serveur temporaire (GYM-345) qui les rattrape.
    //  · GYM-337 — FIREBASE ENFIN RÉFÉRENCÉ + canal de notification Android. Aucun membre
    //    Android n'avait jamais reçu de notification ; `google-services.json` était dans le
    //    dépôt mais appelé nulle part.
    //  · GYM-318 — slug de réinitialisation pris sur le choix local. ⚠️ RAPPELÉ ICI, PAS
    //    NOUVEAU : il figure déjà au bloc 1.1.0. Il est répété parce qu'il n'atteint
    //    réellement les membres qu'avec le binaire qui le transporte — et la 1.1.0 est
    //    restée sans publication de son côté. Ne pas le compter deux fois dans l'ampleur
    //    du train.
    //
    // 🔴 LE PLANCHER DE BUILD A BOUGÉ : 24 EST PRIS. Le bloc 1.1.0 annonçait « ≥ 24 » ;
    // depuis, un build 24 est parti. Le compteur distant a été LU avant ce commit, pas
    // déduit :
    //     eas build:version:get --platform ios     --profile production → 24
    //     eas build:version:get --platform android --profile production → 7
    // Le prochain build doit donc porter buildNumber ≥ 25 côté iOS, et versionCode ≥ 8 côté
    // Android. `autoIncrement: true` s'en charge — ces nombres ne sont PAS déclarés ici, et
    // conformément aux blocs précédents aucun numéro n'est annoncé : seul le PLANCHER l'est.
    //
    // ⚠️ ET LE VERSIONCODE ANDROID COMPTE POUR DE BON À PARTIR DE CE TRAIN. Jusqu'ici il
    // avançait sans conséquence visible, faute de notifications : c'est la première version
    // où une régression Android se verrait chez un membre. Le Play Store refuse un
    // versionCode déjà publié, exactement comme Apple refuse un buildNumber réutilisé.
    //
    // 1.2.1 — RETOUR AU PATCH. Contenu ENTIÈREMENT CORRECTIF : aucune fonctionnalité
    // nouvelle, rien que le membre ne puisse déjà faire. C'est le critère qui sépare ce
    // train des deux sauts MINOR qui précèdent — 1.1.0 changeait ce qu'est l'app,
    // 1.2.0 ce que le membre doit faire ; celui-ci ne corrige que la façon dont on le lui
    // dit.
    //  · GYM-336b — le libellé d'exécution anticipée passe de quatre lignes à une phrase.
    //    Les deux éléments exigés par l'art. VI.53, 1° CDE y sont toujours. ⚠️ LE
    //    CONSENTEMENT PASSE EN VERSION '2' (constants/earlyPerformance.ts) : deux textes
    //    différents ne peuvent pas porter le même numéro, sinon la preuve enregistrée ne
    //    dit plus QUOI a été accepté. Les demandes déjà signées sous '1' ne bougent pas.
    //  · GYM-330b — l'échec réseau à l'acceptation des conditions affichait
    //    « TypeError: Network request failed ». Message lisible, bouton réactivable, et la
    //    logique de blocage INCHANGÉE : un échec ne laisse jamais passer.
    //  · GYM-97 — l'affichage des crédits cesse de se contredire. Le « X utilisée sur Y »
    //    est retiré : son assiette ne comptait que les carnets encore entamés, et un crédit
    //    rendu après annulation la faisait AUGMENTER sans achat. Le solde, lui, était juste
    //    et ne change pas. Sous abonnement actif, la carte dit désormais que les séances
    //    sont conservées jusqu'à l'échéance — elles étaient gelées sans que rien le dise.
    //
    // ⚠️ GYM-105 N'ENTRE PAS DANS CE BINAIRE. Le correctif « Dopamine en dur » porte sur
    // apps/dashboard/src/pages/PaymentSuccess.tsx et PaymentCancel.tsx — des pages WEB du
    // dashboard. Le mobile a son propre écran de retour de paiement, que ce train ne
    // touche pas. Il est livré dans la même PR, pas dans la même app.
    //
    // 🔴 LA 1.2.0 N'A JAMAIS ÉTÉ PUBLIÉE — restée en TestFlight (build 25). Son numéro de
    // version marketing n'est donc PAS consommé : ITMS-90186 / ITMS-90062 ne portent que
    // sur les versions effectivement PUBLIÉES. Rien n'obligeait à passer en 1.2.1 de ce
    // point de vue — c'est le CONTENU qui le justifie, ces trois correctifs étant venus
    // après le build 25. La 1.2.1 remplace la 1.2.0 et la rend caduque.
    //
    // ⚠️ ET C'EST LA MÊME SITUATION QUE LE BLOC 1.1.0, AU RÉSULTAT INVERSE : là, la version
    // marketing libre avait permis de SAUTER un numéro ; ici elle aurait permis de le
    // RÉUTILISER. On ne le réutilise pas — un build 25 circule en TestFlight sous « 1.2.0 »,
    // et deux binaires différents portant le même numéro chez des testeurs est exactement
    // ce que la numérotation sert à éviter.
    //
    // 🔴 LE NUMÉRO DE BUILD, LUI, EST BEL ET BIEN CONSOMMÉ. C'est la distinction que ce
    // bloc rend facile à manquer : la VERSION MARKETING était libre, le NUMÉRO DE BUILD ne
    // l'est pas — un binaire téléversé le brûle, publié ou non. Compteurs distants LUS
    // avant ce commit, pas déduits :
    //     eas build:version:get --platform ios     --profile production → 25
    //     eas build:version:get --platform android --profile production → 9
    // Le prochain build doit donc porter buildNumber ≥ 26 (iOS) et versionCode ≥ 10
    // (Android). `autoIncrement: true` s'en charge — ces nombres ne sont PAS déclarés ici,
    // et conformément aux blocs précédents aucun n'est annoncé : seul le PLANCHER l'est.
    //
    // 1.2.2 — PATCH, ET LE PLUS URGENT DES TRAINS PUBLIÉS JUSQU'ICI. Contenu ENTIÈREMENT
    // CORRECTIF : aucune fonctionnalité nouvelle, rien que le membre ne puisse déjà faire.
    // Même critère que le bloc 1.2.1 — on ne corrige que la façon dont l'app se comporte.
    //
    //  · 🔴 GYM-352 — LA PAGE DE PAIEMENT MOLLIE NE S'OUVRAIT PAS depuis Profil →
    //    Abonnement. Ce n'est pas une gêne d'affichage : c'est de l'argent qui n'entre pas.
    //    MESURÉ EN PRODUCTION, pas déduit — 9 achats échoués, 3 membres, ~600 € non
    //    encaissés les 21 et 22/09. Dans tous les cas la ligne `payments` existe et
    //    `checkout_url` est stockée : le lien Mollie était obtenu, la page n'a jamais été
    //    réglée, le paiement a expiré.
    //    ⚠️ ET LA RÉPARTITION DÉSIGNE UN SEUL ÉCRAN : les 9 échecs viennent tous de Profil →
    //    Abonnement, les 2 achats RÉUSSIS de la feuille de réservation — qui, elle, ne
    //    démonte aucune modale et ne navigue pas avant de présenter le navigateur.
    //    Le correctif désarme le verrou de session avant chaque essai, présente le
    //    navigateur AVANT de naviguer, réessaie une fois, et — surtout — le dit au membre
    //    au lieu de le laisser devant un écran qui tourne cinq minutes.
    //
    //  · Photo du coach sur la fiche de séance. La colonne était remplie par le dashboard
    //    et aucune requête de l'app ne la demandait.
    //
    //  · GYM-336b — le libellé d'exécution anticipée passe de quatre lignes à une phrase.
    //    ⚠️ LE CONSENTEMENT PASSE EN VERSION '2' : deux textes différents ne peuvent pas
    //    porter le même numéro, sinon la preuve enregistrée ne dit plus QUOI a été accepté.
    //  · GYM-330b — l'échec réseau à l'acceptation des conditions affichait
    //    « TypeError: Network request failed ». Message lisible, et la logique de blocage
    //    INCHANGÉE : un échec ne laisse jamais passer.
    //  · GYM-97 — l'affichage des crédits cesse de se contredire.
    //  · GYM-74 — l'écran Studio était entièrement en français codé en dur.
    //
    // ⚠️ LES QUATRE DERNIERS FIGURENT DÉJÀ AU BLOC 1.2.1, ET CE N'EST PAS UN DOUBLON À
    // CORRIGER. Vérifié sur l'historique plutôt que supposé : leurs fusions sont
    // POSTÉRIEURES au commit de bump 1.2.1 (GYM-336b et GYM-97 le 16/09 après lui, GYM-74
    // le 20/09). Un bloc décrit une INTENTION de train ; c'est le BINAIRE qui transporte
    // le correctif jusqu'au membre. Même situation que GYM-318 au bloc 1.2.0, et même
    // conséquence : ne pas les compter deux fois dans l'ampleur du train.
    //
    // 🔴 LA 1.2.1, ELLE, EST BIEN PUBLIÉE — App Store, et Play Store en attente d'examen.
    // C'est ce qui sépare ce bloc des deux précédents : sa version marketing est CONSOMMÉE.
    // ITMS-90186 / ITMS-90062 s'appliquent pleinement, le train 1.2.1 est fermé, et 1.2.2
    // est le premier numéro disponible. Aucun arbitrage à faire ici — contrairement aux
    // blocs 1.1.0 et 1.2.1, où la version libre laissait un choix.
    //
    // 🔴 COMPTEURS DISTANTS LUS AVANT CE COMMIT, PAS DÉDUITS :
    //     eas build:version:get --platform ios     --profile production → 26
    //     eas build:version:get --platform android --profile production → 10
    // Le prochain build doit donc porter buildNumber ≥ 27 (iOS) et versionCode ≥ 11
    // (Android). `autoIncrement: true` s'en charge — ces nombres ne sont PAS déclarés ici,
    // et conformément à tous les blocs précédents aucun n'est annoncé : seul le PLANCHER
    // l'est.
    //
    // ⚠️ LE PLANCHER ANDROID COMPTE POUR DE BON. Le Play Store a la 1.2.1 EN EXAMEN : son
    // versionCode 10 est déposé, donc brûlé, qu'il soit publié ou non — exactement comme
    // un buildNumber téléversé chez Apple.
    //
    // 1.2.3 — PATCH. Contenu ENTIÈREMENT CORRECTIF, et entièrement sur le chemin de l'argent :
    // le retour de paiement. Même critère que les blocs 1.2.1 et 1.2.2 — rien de nouveau que
    // le membre puisse faire, seulement ce que l'app lui dit et où elle le ramène.
    //
    //  · GYM-369 — le checkout part dans le NAVIGATEUR DU SYSTÈME : la vue intégrée ne peut
    //    pas ouvrir une app bancaire.
    //  · 🔴 GYM-374 / 374b — « Ton paiement est bien enregistré » à quelqu'un qui n'a jamais
    //    payé, et « Ton cours est gardé » alors que rien n'est réservé avant son geste. La
    //    fiche décide désormais sur le statut réel du paiement, dès l'ouverture.
    //  · 🔴 GYM-373 — le retour ramène à l'écran d'origine (Profil → Abonnement), et l'écran
    //    de retour SANS clé de paiement ne prétend plus que le paiement est enregistré.
    //  · GYM-371 — `dopamine://payment/success` ouvrait `+not-found` par-dessus le bon écran.
    //  · Xcode 27 — la cible de déploiement iOS vient du dépôt. Pas un correctif membre :
    //    c'est ce qui permet de construire ce binaire.
    //
    // ⚠️ GYM-352b (« Safari était présenté par une vue qui disparaissait », cd8db05) N'EST
    // PAS dans cette liste, et ce n'est pas un oubli. Vérifié sur `eas build:list` plutôt que
    // supposé : il est DÉJÀ dans le build iOS 28 (1.2.2, commit df23a3b du 23/09). Il est
    // en revanche NOUVEAU pour Android : aucun build Android 1.2.2 n'existe — le dernier
    // build Android de production est la 1.2.1 (versionCode 10, commit 275d18d).
    //
    // ⚠️ LE STATUT DE PUBLICATION DE LA 1.2.2 N'EST PAS VÉRIFIÉ ICI : aucun accès App Store
    // Connect ni Play Console depuis ce poste. Contrairement au bloc 1.2.2, ce bloc ne
    // l'affirme donc pas — le saut à 1.2.3 est une décision, pas une déduction.
    //
    // 🔴 COMPTEURS DISTANTS LUS AVANT CE COMMIT (02/11), PAS DÉDUITS :
    //     eas build:version:get --platform ios     --profile production → 28
    //     eas build:version:get --platform android --profile production → 10
    // Le prochain build doit donc porter buildNumber ≥ 29 (iOS) et versionCode ≥ 11
    // (Android). `autoIncrement: true` s'en charge — ces nombres ne sont PAS déclarés ici,
    // et conformément à tous les blocs précédents aucun n'est annoncé : seul le PLANCHER
    // l'est. ⚠️ Le plancher iOS a avancé de DEUX depuis le bloc 1.2.2 (27 et 28, tous deux
    // en 1.2.2) ; le plancher Android, lui, n'a pas bougé.
    //
    // 1.2.4 — PATCH, assumé. La 1.2.3 est publiée : son numéro est consommé, et 1.2.4 est
    // le numéro déjà annoncé partout (Linear, handoff). Le train apporte un écran, mais
    // reste un PATCH par décision, pas par déduction du contenu :
    //
    //  · GYM-391 — l'écran Messages et la cloche avec sa pastille de non-lus. En 1.2.3, la
    //    cloche n'ouvre aucun écran.
    //  · GYM-407 — le toucher d'un push ouvre le même écran que le même message touché dans
    //    Messages. Fin de `/session/undefined` : un `slot_id` absent ou non uuid ouvre Mes
    //    réservations, un type inconnu ouvre Messages. Aucune valeur de `data.type` changée
    //    côté serveur. Le toucher relit aussi le compteur de la cloche.
    //  · GYM-190 C — un abonnement 'past_due' donne accès dans l'app (déjà dans
    //    lib/subscription.ts), cohérent avec l'arrêt par le gérant passé en prod le 03/12.
    //
    // 🔴 COMPTEURS DISTANTS LUS AVANT CE COMMIT (04/12), PAS DÉDUITS :
    //     eas build:version:get --platform ios     --profile production → 32
    //     eas build:version:get --platform android --profile production → 15
    // Le prochain build doit donc porter buildNumber ≥ 33 (iOS) et versionCode ≥ 16
    // (Android). `autoIncrement: true` s'en charge : ces nombres ne sont PAS déclarés ici,
    // et comme dans tous les blocs précédents aucun n'est annoncé, seul le PLANCHER l'est.
    // ⚠️ Les compteurs ont avancé depuis le bloc 1.2.3 (28 et 10 lus le 02/11) : plusieurs
    // builds 1.2.3 sont partis entre-temps, sur les deux plateformes.
    //
    // 1.2.5 — PATCH. La 1.2.4 est publiée et clôturée. Le train :
    //
    //  · GYM-435 — cours gratuit côté membre : pastille « GRATUIT » et panneau
    //    d'explication au planning, tarif, encart et bouton « Réserver gratuitement » sur la
    //    fiche, message de suspension levée pour le seul membre concerné. Messages pour
    //    FREE_STATUS_CHANGED, BOOKING_STATE_CHANGED, SUSPENDED et PROFILE_UNAVAILABLE.
    //    Lecture `activities(*)` : sans la colonne `is_free` (prod avant la migration
    //    GYM-428), le cours est vu payant et rien ne casse.
    //
    //  · GYM-435 (retours du build staging) — pastille sous le titre au planning, sur
    //    l'« Accès libre », l'accueil et les réservations ; rien sur un cours terminé.
    //    « Terminé / En cours / Annulé » quitte la ligne du titre. Libellés français accentués.
    //
    // 🔴 COMPTEURS DISTANTS LUS PAR ANTOINE LE 17/12, DANS UN VRAI TERMINAL, PAS DÉDUITS :
    //     eas build:version:get --platform ios     --profile production → 34
    //     eas build:version:get --platform android --profile production → 17
    // Le prochain build de production doit donc porter buildNumber ≥ 35 (iOS) et
    // versionCode ≥ 18 (Android). `autoIncrement: true` s'en charge : ces nombres ne sont PAS
    // déclarés ici, seul le PLANCHER l'est. Les builds `preview-staging` n'incrémentent pas.
    //
    // 1.2.6 — PATCH, demandé par Antoine (GYM-441). Contenu ENTIÈREMENT CORRECTIF, planning :
    //
    //  · GYM-441 — le planning ne saute plus quand la carte d'un cours gratuit (plus haute)
    //    arrive à l'écran : toute la liste est rendue, par lots en arrière-plan, et les jours
    //    restent au-dessus de leurs cours. Un rechargement (30 s, temps réel, tirer pour
    //    actualiser) garde la liste et sa position, sans repasser par le squelette.
    //
    // ⚠️ Compteurs distants NON relus pour ce train : les lire dans un vrai terminal avant le
    // build de production (`eas build:version:get`), comme pour la 1.2.5.
    version: '1.2.6',
    orientation: 'portrait' as const,
    icon: './assets/icon-dopamine.png',
    userInterfaceStyle: 'automatic' as const,
    newArchEnabled: true,
    // GYM-241 — ÉCRAN DE DÉMARRAGE NATIF. Il affichait `splash-icon.png`, qui était le
    // PLACEHOLDER PAR DÉFAUT D'EXPO (cercles gris concentriques) : même fichier, au SHA
    // près, qu'`adaptive-icon.png`. Jamais remplacé depuis la création du projet — encore
    // le motif « la ressource existe, le consommateur ne la lit pas » (GYM-216/220/224/228),
    // sauf qu'ici c'est la toute première image que voit un membre à l'ouverture.
    //
    // ⚠️ FOND #000000 ET NON #F5F4F0, ET C'EST LE POINT. L'écran animé qui suit
    // (app/index.tsx) est passé au noir pur lui aussi, et affiche EXACTEMENT ce fichier :
    // le passage du natif à l'animé ne se voit plus. Un fond beige suivi d'un fond noir
    // produisait un flash à chaque lancement.
    splash: {
      image: './assets/splash-dopamine.png',
      resizeMode: 'contain' as const,
      backgroundColor: '#000000',
    },
    ios: {
      supportsTablet: false,
      bundleIdentifier: 'be.dopamineclub.app',
      usesAppleSignIn: true,
      // Universal Links (GYM-45 moitié B) : les liens https://links.viniz.app/dopamine/*
      // (ex. confirm-waitlist du mail waitlist) ouvrent l'app au lieu du fallback web.
      // AASA servie par apps/links (/.well-known/apple-app-site-association, paths /dopamine/*).
      associatedDomains: ['applinks:links.viniz.app'],
      infoPlist: {
        NSFaceIDUsageDescription: 'Dopamine utilise Face ID pour sécuriser ta connexion.',
        ITSAppUsesNonExemptEncryption: false,
      },
    },
    android: {
      // GYM-241 — ICÔNE ANDROID. `adaptive-icon.png` était le placeholder Expo : c'est le
      // logo que Nico et les membres voyaient dans la liste des applications.
      //
      // ⚠️ CE FICHIER EST GÉNÉRÉ, ET IL FALLAIT LE GÉNÉRER. Android ne garantit d'afficher
      // que le CERCLE CENTRAL de 66 % de l'avant-plan ; tout ce qui déborde est rogné par
      // le masque du lanceur. Mesuré sur `icon-dopamine.png` (le « D » en 1024) : le motif
      // atteint 75 % du demi-côté — les pointes de la lettre auraient été coupées.
      // `adaptive-icon-dopamine.png` est ce même « D » remis à l'échelle sur un fond noir
      // 1024×1024, mesuré à 64,1 % : il tient dans la zone sûre avec une marge.
      //
      // ⚠️ `dopamine-logo-d.png` N'A PAS ÉTÉ RETENU malgré son nom : 256×256, soit un
      // quart de la résolution attendue. Il aurait été agrandi par le lanceur, donc flou.
      //
      // backgroundColor NOIR, accordé au fond du logo : l'avant-plan est opaque, un fond
      // beige serait apparu en anneau autour du masque circulaire.
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon-dopamine.png',
        backgroundColor: '#000000',
      },
      package: 'be.dopamineclub.app',
      edgeToEdgeEnabled: true,
      // ── GYM-337 — FIREBASE / FCM. Sans cette ligne, AUCUN membre Android ne reçoit de
      // notification : le fichier était déposé dans le dépôt mais référencé NULLE PART, et
      // le plugin Gradle de Google n'a rien à lire au moment du build.
      //
      // 🔴 POSÉ UNE SEULE FOIS, DANS LE BLOC COMMUN — ET NON TROIS FOIS DANS LES VARIANTES.
      // Le cockpit a enregistré les TROIS applications (be.dopamineclub.app, app.viniz,
      // app.viniz.staging) dans UN SEUL projet Firebase (viniz-54637) : ce fichier porte
      // donc les trois clients, et c'est le plugin Gradle qui choisit celui dont le
      // `package_name` correspond à l'`applicationId` de la build. Le chemin ne DIFFÈRE pas
      // d'une variante à l'autre — il n'a donc rien à faire dans un bloc de variante.
      //
      // C'est aussi la règle de ce fichier, posée en GYM-258 : la configuration Dopamine
      // s'écrit d'un seul tenant, et les variantes n'ALTÈRENT que ce qui change. Trois
      // copies seraient trois endroits où l'oublier — et ce fichier sait déjà ce que ça
      // coûte : le bloc `isViniz` porte en toutes lettres une icône « pas posée ici ».
      //
      // ⚠️ CE FICHIER N'EST PAS UN SECRET et doit rester VERSIONNÉ : il ne contient que des
      // identifiants publics, embarqués en clair dans chaque APK. Vérifié — aucun
      // `.gitignore` du dépôt ne l'exclut (`git check-ignore` ne le matche pas) ; il n'était
      // simplement jamais passé par `git add`.
      //
      // ⚠️ RIEN CÔTÉ iOS, ET C'EST NORMAL : les notifications y passent par APNs via Expo,
      // sans Firebase. Aucun `GoogleService-Info.plist` n'existe, et il n'en faut pas.
      googleServicesFile: './google-services.json',
    },
    web: {
      favicon: './assets/favicon.png',
      bundler: 'metro' as const,
      output: 'single' as const,
    },
    plugins: [
      // ═════════════════════════════════════════════════════════════════════════════════
      // 🔴 XCODE 27 — LA CIBLE DE DÉPLOIEMENT VIENT DU DÉPÔT, PLUS DU GABARIT
      // ═════════════════════════════════════════════════════════════════════════════════
      // Xcode 27 n'accepte qu'une cible entre 15.0 et 27.0, et refuse de compiler sinon.
      // `ios/` étant régénéré à chaque `prebuild` (et par `eas build --local`), un
      // correctif à la main ne survit pas : le réglage doit être DÉCLARÉ.
      //
      // ⚠️ 15.1, ET CE N'EST PAS UN CHOIX ARBITRAIRE. C'est EXACTEMENT la valeur déjà en
      // vigueur, vérifiée sur le projet généré plutôt que supposée :
      //   · le Podfile du SDK 54 lit `podfile_properties['ios.deploymentTarget'] || '15.1'` ;
      //   · `min_ios_version_supported` de React Native 0.81 rend '15.1' ;
      //   · le projet Xcode de l'app porte déjà `IPHONEOS_DEPLOYMENT_TARGET = 15.1` (×4).
      // Déclarer 15.1 ÉCRIT donc ce qui était déjà calculé : les builds EAS distants — la
      // chaîne qui produit nos binaires publiés — ne changent pas d'un octet.
      //
      // ⚠️ ET AUCUN MEMBRE N'EST PERDU, pour la même raison : les binaires publiés ciblent
      // déjà iOS 15.1. On ne relève rien, on FIGE. iOS 15 couvre l'iPhone 6s et au-delà.
      ['expo-build-properties', { ios: { deploymentTarget: '15.1' } }],
      // ⚠️ ET CE GREFFON EST INDISPENSABLE — la ligne ci-dessus ne suffit PAS, mesuré :
      // trois BUNDLES DE RESSOURCES (RNCAsyncStorage_resources, RNSVGFilters, le bundle de
      // confidentialité de Sentry) gardent la cible de leur podspec, et rien ne les relève.
      // Voir l'en-tête du greffon pour le relevé complet.
      ['./plugins/withPodsDeploymentTarget', { deploymentTarget: '15.1' }],
      'expo-router',
      'expo-secure-store',
      'expo-apple-authentication',
      'expo-local-authentication',
      // ⚠️ GYM-324 — `notificationOptions` EST SORTI DU TABLEAU, ET C'EST TOUT LE CORRECTIF.
      // `plugins[]` est PARTAGÉ par les trois variantes : la couleur d'accent des
      // notifications y était donc le lime de DOPAMINE (#C8F000) pour l'app Viniz aussi,
      // dont l'accent est #C8FF3D. Un membre d'une salle Viniz voyait ses notifications
      // teintées de la couleur d'un autre club.
      //
      // Les valeurs restent écrites TELLES QUELLES ici — la règle de ce fichier (GYM-258)
      // est que la configuration Dopamine s'écrit d'un seul tenant et que la variante
      // l'ALTÈRE dans son bloc isolé. Une référence nommée est ce qui rend cette altération
      // possible sans truffer le tableau d'un ternaire, et sans aller chercher l'entrée à
      // l'exécution par son nom de plugin — recherche non typée qui casserait en silence
      // le jour où l'ordre du tableau change.
      ['expo-notifications', notificationOptions],
      'expo-web-browser',
      'expo-localization',
      'expo-font',
      // GYM-152 — purpose strings explicites (rejet Apple #2). Le plugin écrit
      // NSPhotoLibraryUsageDescription / NSCameraUsageDescription dans Info.plist.
      // Seul usage réel : app/profile/edit.tsx (photo de profil, pickFromLibrary + caméra).
      // microphonePermission: false → retire NSMicrophoneUsageDescription (pas de vidéo).
      [
        'expo-image-picker',
        {
          photosPermission:
            'Dopamine accède à ta photothèque pour te permettre de choisir une photo de profil, affichée sur ton compte membre.',
          cameraPermission:
            "Dopamine utilise l'appareil photo pour te permettre de prendre une photo de profil, affichée sur ton compte membre.",
          microphonePermission: false,
        },
      ],
      // ── GYM-271 — SOURCE MAPS SENTRY ────────────────────────────────────────────
      // Aujourd'hui une stacktrace de production se lit `main.jsbundle:110664` : le
      // bundle Hermes est minifié, et sans source maps un crash ne désigne aucun
      // fichier, aucune ligne, aucune fonction. Diagnostiquer un bug membre revient à
      // deviner.
      //
      // MÉTHODE RETENUE — le plugin de config officiel de la version INSTALLÉE
      // (@sentry/react-native 7.2.0, vérifié dans node_modules) :
      // `@sentry/react-native/expo` exporte `withSentry`, qui écrit `sentry.properties`
      // et branche les étapes natives (script `sentry-xcode.sh` côté iOS, `sentry.gradle`
      // côté Android). L'upload se fait alors PENDANT le build natif EAS — « Source maps
      // for the Release version of your application are uploaded automatically during the
      // native application build » (docs.sentry.io, plateforme react-native, setup Expo).
      //
      // ⚠️ POURQUOI LA FORME « ENTRÉE DE plugins » ET NON LE WRAPPER `withSentry(config)`
      // MONTRÉ PAR LA DOC : Expo résout `'@sentry/react-native/expo'` vers ce même
      // `withSentry` et l'appelle avec ces props — les deux formes exécutent le même code.
      // Celle-ci laisse la STRUCTURE de ce fichier intacte, ce qui est la règle posée par
      // GYM-258 : la configuration Dopamine reste écrite d'un seul tenant, et la variante
      // staging continue de l'altérer dans son bloc isolé. Re-shaper l'export pour le
      // wrapper aurait touché la ligne même que ce fichier protège.
      //
      // ⚠️ AUCUN TOKEN ICI, JAMAIS. Le plugin AVERTIT explicitement si on lui passe
      // `authToken` (« Detected unsecure use of authToken ») et le retire de la config
      // avant écriture. Le jeton vient de `SENTRY_AUTH_TOKEN`, posé en secret EAS par
      // Antoine — cf. docs/ops/mobile-sourcemaps.md.
      //
      // 🔴 `organization` / `project` SONT ÉCRITS ICI, ET PLUS LUS DANS L'ENVIRONNEMENT.
      //
      // La première version les laissait à `undefined` en comptant sur le repli du plugin
      // vers SENTRY_ORG / SENTRY_PROJECT. Ce repli EXISTE bien — sentry.properties reçoit
      // « falling back to SENTRY_ORG environment variable » — mais il ne vaut que si les
      // variables sont réellement posées. Elles ne l'ont jamais été, et la build
      // preview-staging a échoué à l'étape sentry-cli :
      //     « A project ID or slug is required (provide with --project) »
      // Le plugin tournait, chargeait sentry.properties, et n'y trouvait aucune cible.
      //
      // Ces deux valeurs ne sont NI des secrets NI des données de salle : ce sont les
      // coordonnées du projet Sentry de l'app mobile, identiques pour tous les profils de
      // build. Les versionner ici, c'est UNE source, qui ne peut pas manquer à l'appel —
      // à l'inverse d'une variable d'environnement qu'il faut penser à poser sur chaque
      // profil, et dont l'absence ne se voit qu'au milieu d'une build.
      //
      // ⚠️ SEUL LE JETON RESTE UN SECRET (SENTRY_AUTH_TOKEN, secret EAS). Le plugin refuse
      // explicitement `authToken` dans cette config — il avertit et le retire avant
      // écriture. Ne jamais l'ajouter ici.
      //
      // Forme conforme au typage de la version installée (7.2.0,
      // plugin/build/withSentry.d.ts) :
      //     interface PluginProps { organization?, project?, authToken?, url?,
      //                             experimental_android? }
      [
        '@sentry/react-native/expo',
        {
          organization: 'nexxia-studio',
          project: 'dopamine-mobile',
          url: 'https://sentry.io/',
        },
      ],
    ],
    experiments: {
      typedRoutes: true,
    },
    scheme: 'dopamine',
    extra: {
      eas: {
        projectId: '3c7e7738-841a-4edb-811f-7247ec1678f9',
      },
      // Active gym id. Override per environment via EXPO_PUBLIC_GYM_ID;
      // defaults to the Dopamine gym so behavior is unchanged without the var.
      gymId: process.env.EXPO_PUBLIC_GYM_ID ?? 'a0000000-0000-0000-0000-000000000001',
      // ── GYM-102 (5a) — LE MODE, DÉCLARÉ. PAS DÉDUIT. ──────────────────────────────
      //
      // 🔴 LE REPLI EST `single`, ET C'EST TOUT LE POINT. Oublier de poser cette variable
      // doit produire le comportement de Dopamine — jamais un écran de recherche de salle
      // chez ses membres. C'est le seul sens dans lequel l'oubli est sans danger.
      //
      // POURQUOI UNE VARIABLE ET PAS UNE DÉDUCTION. Le mode se lisait jusqu'ici dans la
      // PRÉSENCE de `gymId`. Deux faits ont fermé cette voie :
      //  · EAS REFUSE une valeur vide (« is not allowed to be empty ») — la build échoue
      //    avant de démarrer, donc `EXPO_PUBLIC_GYM_ID: ""` n'est pas exprimable ;
      //  · une variable ABSENTE traverse le `??` ci-dessus et rend l'uuid de Dopamine.
      // Entre les deux, le mode `multi` était tout simplement inatteignable par un profil.
      //
      // Et le BUNDLE ne peut pas trancher non plus : `app.viniz.staging` sert DÉJÀ les
      // deux modes — `preview-staging` en single, `preview-viniz` en multi. Un même
      // identifiant Apple, deux comportements : la déduction n'a rien à quoi se raccrocher.
      gymMode: process.env.EXPO_PUBLIC_GYM_MODE ?? 'single',
    },
  },
}

// ── Variante « Viniz Staging » ────────────────────────────────────────────────────
// Tout ce qui suit ne s'exécute QUE si EXPO_PUBLIC_APP_VARIANT vaut 'staging'. La build
// de production ne traverse jamais ce bloc.
if (isStaging) {
  const e = config.expo

  e.name = 'Viniz Staging'
  // ⚠️ `slug` et `extra.eas.projectId` NE CHANGENT PAS : ils identifient le PROJET EAS,
  // pas l'application. Les deux variantes vivent dans le même projet EAS et se
  // distinguent par leur profil de build et leur canal — changer le slug reviendrait à
  // créer un second projet et à perdre l'historique de builds et les credentials.

  e.ios.bundleIdentifier = 'app.viniz.staging'
  e.android.package = 'app.viniz.staging'
  e.scheme = 'viniz-staging'

  // ⚠️ AUCUN associatedDomains. Les Universal Links https://links.viniz.app/* sont
  // revendiqués par l'app de PRODUCTION via son AASA ; les revendiquer aussi ici ferait
  // se disputer deux apps le même lien sur un même appareil. Conséquence assumée et
  // documentée en PR : sur la variante staging, les liens de réinitialisation de mot de
  // passe et de retour de paiement Mollie ouvrent la page web de repli, pas l'app.
  delete (e.ios as { associatedDomains?: string[] }).associatedDomains

  // Marque Viniz + bandeau STAGING. Générés par scripts/generate-viniz-staging-assets.js
  // à partir des assets du dépôt viniz-site ; AUCUN asset Dopamine n'est touché.
  e.icon = './assets/viniz/icon-staging.png'
  e.splash.image = './assets/viniz/splash-staging.png'
  e.splash.backgroundColor = '#4827B4'
  e.android.adaptiveIcon.foregroundImage = './assets/viniz/adaptive-icon-staging.png'
  e.android.adaptiveIcon.backgroundColor = '#4827B4'

  // La chaîne de permission est affichée par iOS dans une alerte système : y laisser
  // « Dopamine » sur une app nommée « Viniz Staging » désigne la mauvaise application au
  // testeur. Hors de la liste du lot, mais sans effet possible sur la production.
  e.ios.infoPlist.NSFaceIDUsageDescription =
    'Viniz Staging utilise Face ID pour sécuriser ta connexion.'
}

// ── Variante « Viniz » (PRODUCTION) ───────────────────────────────────────────────
// Tout ce qui suit ne s'exécute QUE si EXPO_PUBLIC_APP_VARIANT vaut 'viniz'. La build de
// Dopamine ne traverse ni ce bloc ni le précédent.
//
// 🔴 SANS CE BLOC, LE PROFIL `production-viniz` AURAIT BÂTI DOPAMINE. C'est le piège de ce
// lot, et il est silencieux : `isStaging` est faux pour toute valeur autre que 'staging',
// donc une variante inconnue retombe sur la configuration Dopamine ÉCRITE PLUS HAUT —
// bundle be.dopamineclub.app, nom « Dopamine », icône Dopamine. Le build aurait réussi, et
// serait parti sur la fiche App Store de Nico.
if (isViniz) {
  const e = config.expo

  e.name = 'Viniz'
  // ⚠️ `slug` et `extra.eas.projectId` NE CHANGENT PAS — même raison qu'en staging : ils
  // identifient le PROJET EAS, pas l'application. Les trois apps vivent dans le même
  // projet et se distinguent par leur profil de build.

  // 🔴 LA VERSION REPART DE 1.0.0, ET CE N'EST PAS UN OUBLI.
  // `app.viniz` est une app NEUVE sur l'App Store : sa fiche (ascAppId 6809463633) n'a
  // jamais rien reçu. Les contraintes ITMS-90186 / ITMS-90062 portent sur l'historique
  // d'UNE fiche — celui de Dopamine ne la concerne pas. Reprendre 1.1.0 annoncerait à ses
  // premiers utilisateurs une app déjà passée par onze trains qui n'existent pas pour elle.
  e.version = '1.0.0'

  e.ios.bundleIdentifier = 'app.viniz'
  e.android.package = 'app.viniz'

  // ⚠️ SCHEME 'viniz' — CHOIX DE CE LOT, à connaître. Le laisser à 'dopamine' ferait se
  // disputer deux apps le même `dopamine://` sur un appareil qui a les deux, et iOS
  // trancherait de façon imprévisible. 'viniz-staging' est déjà pris par l'autre variante.
  e.scheme = 'viniz'

  // 🔴 `associatedDomains` EST CONSERVÉ, ET C'EST LA DIFFÉRENCE AVEC LE BLOC STAGING.
  // L'AASA servie par apps/links déclare `2B239M7MJL.app.viniz` avec le composant `/*`
  // (toutes les salles, sauf /dopamine/* explicitement exclu) : CETTE app est celle que ce
  // composant désigne. Sans `applinks:links.viniz.app` dans le binaire, la moitié app de
  // l'appariement manquerait — les Universal Links de toutes les salles s'ouvriraient dans
  // le navigateur, sans qu'aucune erreur ne le signale.
  //
  // Le bloc staging, lui, SUPPRIME ce domaine, et pour la raison inverse : `app.viniz.staging`
  // n'est déclaré nulle part dans l'AASA, et le revendiquer ferait concurrence à celle-ci.
  //
  // ⚠️ apps/links/README.md marque `2B239M7MJL.app.viniz` « appID À CONFIRMER AVANT
  // DÉPLOIEMENT ». Ce lot est ce qui le confirme : le bundle existe désormais, avec
  // l'équipe 2B239M7MJL (cf. le profil submit d'eas.json). La note du README pourra tomber
  // quand la première build sera passée — elle n'est pas retirée ici, aucune build n'ayant
  // encore prouvé l'appariement sur un téléphone.

  // La chaîne de permission est affichée par iOS dans une alerte système : y laisser
  // « Dopamine » sur une app nommée « Viniz » désigne la mauvaise application au membre.
  e.ios.infoPlist.NSFaceIDUsageDescription =
    'Viniz utilise Face ID pour sécuriser ta connexion.'

  // ── GYM-324 — L'ACCENT DES NOTIFICATIONS ──────────────────────────────────────────
  // #C8FF3D, le lime VINIZ, et non le #C8F000 de Dopamine posé dans `plugins[]`.
  // ⚠️ ALTÉRATION EN PLACE d'un objet partagé : elle ne vaut que parce que ce bloc ne
  // s'exécute QUE sous la variante `viniz`. La build Dopamine ne le traverse jamais.
  // ⚠️ LA VARIANTE STAGING N'EST PAS TOUCHÉE, ET C'EST UN CHOIX DE CADRAGE, pas un oubli :
  // la preuve exigée est « seule `viniz` change ». Elle porte pourtant le MÊME défaut —
  // app brandée Viniz, notifications au lime de Dopamine. Signalé en PR.
  e.plugins = e.plugins.map((entry) =>
    Array.isArray(entry) && entry[0] === 'expo-notifications'
      ? ['expo-notifications', { ...notificationOptions, color: '#C8FF3D' }]
      : entry,
  )

  // ── GYM-347 — L'ICÔNE DE PRODUCTION ───────────────────────────────────────────────
  // 🔴 CES TROIS ASSETS EXISTAIENT DÉJÀ, ET PERSONNE NE LES A VUS. Ils viennent de la PR
  // #264 (GYM-331), relue et fusionnée le 07/09 à 16 h 24 — mais DANS la branche
  // `gym-eas-production-viniz`, que la PR #263 venait d'emporter dans `develop`
  // VINGT-SEPT SECONDES plus tôt. La branche n'a jamais été refusionnée : GitHub affichait
  // #264 « merged », et le travail est resté trois commits en avance, invisible.
  // Constat TestFlight (build 2, 1.0.0) : l'app « Viniz » portait le logo Dopamine.
  //
  // ⚠️ CE N'EST PAS LE MOTIF DE google-services.json (GYM-337), et la nuance compte pour
  // s'en prémunir : là, le fichier était sur le disque et n'était JAMAIS passé par
  // `git add`. Ici, il était committé et relu — rangé dans une branche déjà consommée.
  // Deux causes différentes, un même symptôme : le travail existe et l'intégration ne le
  // voit pas. Ce que les deux partagent, c'est qu'AUCUN signal n'a été émis.
  //
  // Rastérisée depuis `assets/viniz/viniz-icon.svg` — depuis le VECTEUR, et non par
  // agrandissement de `icon-512.png` : un 512 poussé à 1024 aurait été flou, le motif
  // exact pour lequel `dopamine-logo-d.png` avait été écarté en GYM-241.
  //
  // Vérifié sur le fichier lui-même, pas sur sa description (contrôle REFAIT ici) :
  //   · 1024×1024, PNG type 2 (truecolor RGB), 8 bits, non entrelacé ;
  //   · AUCUN canal alpha et AUCUN chunk `tRNS`. Exigence de l'App Store, pas une
  //     préférence : une icône transparente est refusée en ITMS-90717, à la SOUMISSION —
  //     donc après la build, quand le train est déjà lancé ;
  //   · fond #4827B4 plein jusqu'aux quatre coins, marque en #C8FF3D ;
  //   · aucun bandeau « STAGING » — ce n'est pas un dérivé des assets de la variante.
  e.icon = './assets/viniz/icon-1024.png'

  // ── L'ICÔNE ADAPTATIVE ANDROID ────────────────────────────────────────────────────
  // 🔴 C'EST UN SECOND FICHIER, ET IL LUI EN FALLAIT UN. Android ne garantit d'afficher
  // que le CERCLE CENTRAL de 66 % de l'avant-plan ; le reste est rogné par le masque du
  // lanceur. `icon-1024.png` ci-dessus atteint 86,1 % — sa barre de pouls court de x=77 à
  // x=948 et ses deux extrémités auraient été coupées, le pouls devenant un accent sans
  // ligne. `adaptive-icon-1024.png` est la MÊME marque remise à l'échelle, mesurée à
  // 58,5 %. Exactement le geste, et la raison, de GYM-241 pour Dopamine.
  //
  // ⚠️ LA MESURE EST RADIALE, PAS AXIALE : la zone sûre est un CERCLE, donc ce qui compte
  // est la distance au centre du pixel le plus éloigné — pas son écart en x ou en y, qui
  // la sous-estime. Recalé sur les chiffres consignés par GYM-241 :
  // `adaptive-icon-dopamine.png` 65,8 % et `icon-dopamine.png` 78,4 %. Les deux concordent.
  //
  // ⚠️ ET ELLE PASSE PAR LES DEUX MESURES : 57,9 % en axial, 58,5 % en radial. Elles
  // convergent ici parce que le motif est une barre LARGE ET BASSE — son point extrême est
  // presque sur l'axe horizontal. Sur le « D » de Dopamine, plus carré, elles s'écartent
  // de dix-sept points : c'est pourquoi il ne faut pas se fier à l'axiale.
  //
  // backgroundColor #4827B4, accordé au fond du fichier : l'avant-plan est opaque, mais
  // une couleur discordante apparaîtrait en anneau si un lanceur applique un masque plus
  // petit que l'image.
  e.android.adaptiveIcon.foregroundImage = './assets/viniz/adaptive-icon-1024.png'
  e.android.adaptiveIcon.backgroundColor = '#4827B4'

  // ── L'ÉCRAN DE DÉMARRAGE ──────────────────────────────────────────────────────────
  // ⚠️ PAR LA CLÉ `splash`, PAS PAR LE PLUGIN `expo-splash-screen` — vérifié avant
  // d'écrire. Le paquet est en dépendance mais n'est PAS déclaré dans `plugins` : le bloc
  // Dopamine passe par la clé de haut niveau, et la variante staging l'altère en place de
  // la même façon. On reprend ce motif plutôt que d'introduire un second mécanisme dans le
  // seul bloc qui n'existe encore chez personne.
  //
  // `resizeMode` reste 'contain', hérité du bloc Dopamine : l'image est carrée (1284²) et
  // doit être centrée sans recadrage, jamais étirée.
  e.splash.image = './assets/viniz/splash-1284.png'
  e.splash.backgroundColor = '#4827B4'
  // ⚠️ LE FOND ACCOMPAGNE L'IMAGE, ET C'EST LA LEÇON DE GYM-241. Le noir de Dopamine sous
  // une image à fond violet produirait un cadre noir autour du carré, puis un flash au
  // passage vers l'écran animé. Les deux valeurs se posent ensemble ou pas du tout.
}

export default config
