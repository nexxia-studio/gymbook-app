---
paths:
  - "apps/dashboard/src/**"
  - "apps/mobile/**"
---
# Règles frontend

<!-- Générique du kit : vaut pour apps/dashboard (React + Vite). Pour apps/mobile (Expo), suivre les composants RN existants à la place de shadcn/Tailwind. Ne pas créer un fichier cité ici s'il n'existe pas : suivre l'existant. -->

- Composants : fonction nommée, props typées explicitement, un composant par fichier, nom de fichier = nom du composant en PascalCase.
- Données serveur : TanStack Query uniquement (`useQuery` / `useMutation`), clés de query cohérentes avec l'existant. Pas de `useEffect` + `fetch`.
- Supabase côté client : via `apps/dashboard/src/lib/supabase.ts` (dashboard) ou le client existant du mobile, jamais instancié ailleurs. Types générés depuis `apps/dashboard/src/types/database.ts`, pas de `any`.
- UI : shadcn/ui + Tailwind. Couleurs, polices, espacements : tokens définis dans DESIGN.md et déclarés dans `@theme` (Tailwind v4), jamais de valeur arbitraire en dur (`#36f1a6`, `mt-[13px]`).
- Formulaires : react-hook-form + zod, le même schéma zod que côté serveur quand il existe.
- Montants : stocker en cents, formater à l'affichage avec l'aide de formatage existante, locale `fr-BE`.
- États : chaque écran de liste gère vide / chargement / erreur. Chaque action asynchrone désactive son bouton pendant l'appel.
- Mobile d'abord : vérifier à 390 px avant 1440 px. Zones tactiles ≥ 44 px.
- Tests : Vitest + Testing Library, un fichier `*.test.tsx` à côté du composant pour toute logique conditionnelle. Pas de test de snapshot.

## Pièges ViNiZ

- Count-up de `apps/mobile/app/(tabs)/studio.tsx` : déclencher dans `useEffect([data])`, pas au montage (sinon il anime des zéros).
- Vercel : ne pas marquer les clés anon « Sensitive » (elles sont publiques par nature et deviennent illisibles pour le build).
- Mobile : EAS construit à partir du code LOCAL (`git pull` avant tout build). Toujours `EXPO_NO_DOTENV=1`. Toute commande `eas` qui lit stdin se lance dans un vrai terminal, jamais depuis Claude Code.
- Textes UI : pas de tirets longs (GYM-390).
