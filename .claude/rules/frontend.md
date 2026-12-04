---
paths:
  - "apps/dashboard/src/**"
  - "apps/mobile/**"
---
# Règles frontend

<!-- Stack réelle de apps/dashboard (lue dans son package.json). apps/mobile (Expo) : suivre les composants et clients existants du mobile. Ne pas créer un fichier ou une lib cités nulle part : suivre l'existant. -->

- Stack dashboard : React 19, react-router 7 (`react-router-dom`), Tailwind v4, lucide-react (icônes), Sentry (`@sentry/react`).
- Données serveur : TanStack Query (`useQuery` / `useMutation`). État client : zustand. Pas de `useEffect` + `fetch`.
- Supabase côté client : via `apps/dashboard/src/lib/supabase.ts` (dashboard) ou le client existant du mobile, jamais instancié ailleurs. Types depuis `apps/dashboard/src/types/database.ts`, pas de `any`.
- Textes UI : i18next (`react-i18next`), aucun texte UI en dur.
- Dates : `date-fns-tz`, toujours dans le fuseau de la salle (`nexxia_gyms.timezone`), jamais celui du navigateur.
- Montants : vérifier l'unité de la colonne (euros numeric ou `_cents`, voir `.claude/rules/supabase.md`), formater à l'affichage en locale `fr-BE`.
- Composants : fonction nommée, props typées explicitement.
- États : chaque écran de liste gère vide / chargement / erreur. Chaque action asynchrone désactive son bouton pendant l'appel.
- Tests : un script `npm run test:<nom>` dans `apps/dashboard/package.json` qui lance `npx tsx src/tests/<nom>.test.ts`, sur le modèle des tests existants. Pas de nouvelle lib de formulaire ni de test sans justification dans le plan.

## Pièges ViNiZ

- Count-up de `apps/mobile/app/(tabs)/studio.tsx` : déclencher dans `useEffect([data])`, pas au montage (sinon il anime des zéros).
- Vercel : ne pas marquer les clés anon « Sensitive » (elles sont publiques par nature et deviennent illisibles pour le build).
- Mobile : EAS construit à partir du code LOCAL (`git pull` avant tout build). Toujours `EXPO_NO_DOTENV=1`. Toute commande `eas` qui lit stdin se lance dans un vrai terminal, jamais depuis Claude Code.
- Textes UI : pas de tirets longs (GYM-390).
