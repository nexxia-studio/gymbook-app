// GYM-440 — GARDE-FOU DES IMPORTS DISTANTS DES FONCTIONS SERVEUR.
//
//     cd supabase/functions && deno test --no-check --allow-read _shared/remote_imports_test.ts
//
// POURQUOI. Le 17/12/2026, esm.sh a reconstruit `tslib@2.8.1/denonext/tslib.mjs` : même URL,
// même version, autre contenu. `deno.lock` a refusé l'empreinte et la CI est restée rouge.
// Un CDN qui transpile à la demande ne garantit pas des octets stables. Le registre npm les
// garantit : une version publiée ne peut pas être republiée, son `integrity` sha512 est fixe.
//
// CE TEST échoue si, dans un fichier source de supabase/functions (tests compris) :
//   · un import ou export vise une URL http(s):// (esm.sh, deno.land, cdn…) ;
//   · un spécifiant `npm:` ou `jsr:` n'a pas de version exacte (`@2`, `@^2.1.0`, `@latest`, rien).
//
// LIMITES CONNUES : analyse textuelle des `from '…'`, `import '…'` et `import('…')` littéraux.
// Ne sont pas vus : un spécifiant construit dynamiquement ou en gabarit (`import(`…`)`), les
// directives `@deno-types` et `/// <reference types>`, un alias déclaré dans un `deno.json`
// de fonction, et ce fichier lui-même (exclu pour ses exemples). Filet : le lock est figé par
// `deno.json` (racine), tout import absent de `deno.lock` fait échouer la CI.
function eq(actual: unknown, expected: unknown): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`attendu : ${e}\n  obtenu  : ${a}`)
}

const FUNCTIONS_DIR = new URL('..', import.meta.url)
const SOURCE_EXT = /\.(ts|tsx|js|mjs)$/
const SELF = '_shared/remote_imports_test.ts'

async function sources(dir: URL, prefix = ''): Promise<string[]> {
  const out: string[] = []
  for await (const e of Deno.readDir(dir)) {
    const rel = prefix + e.name
    if (e.isDirectory) out.push(...await sources(new URL(e.name + '/', dir), rel + '/'))
    // Ce fichier est exclu : ses exemples de règles contiennent des URL volontairement.
    else if (SOURCE_EXT.test(e.name) && rel !== SELF) out.push(rel)
  }
  return out.sort()
}

// Spécifiants des imports et exports statiques et dynamiques littéraux.
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)(['"])([^'"\n]+)\1/g

export function specifiers(src: string): string[] {
  return [...src.matchAll(SPECIFIER)].map((m) => m[2])
}

// npm:|jsr:<nom>@<x.y.z>[-pré][/sous-chemin], nom éventuellement à portée (@scope/nom).
const NPM_EXACT = /^(npm|jsr):(@[a-z0-9._-]+\/)?[a-z0-9._-]+@\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\/.*)?$/

export function violation(spec: string): string | null {
  if (/^https?:\/\//i.test(spec)) return 'import distant (URL)'
  if (spec.startsWith('npm:') && !NPM_EXACT.test(spec)) return 'npm sans version exacte'
  if (spec.startsWith('jsr:') && !NPM_EXACT.test(spec)) return 'jsr sans version exacte'
  return null
}

Deno.test('règles : URL refusée, npm exige une version exacte', () => {
  eq(violation('https://esm.sh/@supabase/supabase-js@2'), 'import distant (URL)')
  eq(violation('https://esm.sh/standardwebhooks@1.0.0'), 'import distant (URL)')
  eq(violation('http://deno.land/std/x.ts'), 'import distant (URL)')
  eq(violation('npm:@supabase/supabase-js@2'), 'npm sans version exacte')
  eq(violation('npm:@supabase/supabase-js@^2.110.7'), 'npm sans version exacte')
  eq(violation('npm:@supabase/supabase-js@latest'), 'npm sans version exacte')
  eq(violation('npm:standardwebhooks'), 'npm sans version exacte')
  eq(violation('npm:@supabase/supabase-js@2.110.7'), null)
  eq(violation('npm:standardwebhooks@1.0.0'), null)
  eq(violation('npm:foo@1.2.3-beta.1/sub/path'), null)
  eq(violation('jsr:@std/assert@1'), 'jsr sans version exacte')
  eq(violation('jsr:@std/assert@1.0.13'), null)
  eq(violation('./logic.ts'), null)
  eq(violation('../_shared/cors.ts'), null)
})

Deno.test('extraction : from, import nu, import() dynamique, export from', () => {
  const src = [
    `import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'`,
    `import type { X } from "./types.ts"`,
    `import 'npm:side-effect@1.0.0'`,
    `const m = await import('https://cdn.example/x.js')`,
    `export { y } from '../_shared/y.ts'`,
    `// un commentaire qui parle d'esm.sh sans import`,
  ].join('\n')
  eq(specifiers(src), [
    'https://esm.sh/@supabase/supabase-js@2',
    './types.ts',
    'npm:side-effect@1.0.0',
    'https://cdn.example/x.js',
    '../_shared/y.ts',
  ])
})

Deno.test('supabase/functions : aucun import distant, npm à version exacte', async () => {
  const files = await sources(FUNCTIONS_DIR)
  if (files.length < 50) throw new Error(`trop peu de fichiers lus (${files.length}) : le parcours est cassé`)
  const found: string[] = []
  for (const f of files) {
    const src = await Deno.readTextFile(new URL(f, FUNCTIONS_DIR))
    for (const s of specifiers(src)) {
      const v = violation(s)
      if (v) found.push(`${f} : ${s} (${v})`)
    }
  }
  eq(found, [])
})
