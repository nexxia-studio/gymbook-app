// GYM-428 — GARDE-FOU DES SITES D'APPEL DE `create_booking_atomic`, `promote_waitlist_atomic` ET `cancel_booking_atomic`.
//
//     deno test --allow-read --no-check supabase/functions/_shared/rpc_callsites_test.ts
//
// POURQUOI. create_booking_atomic et promote_waitlist_atomic portent `p_expect_free` : c'est lui qui rejoue sous verrou la gratuité
// décidée côté Edge Function. Un site d'appel qui construit ses paramètres à la main peut
// lever des gardes sans `p_expect_free = true` (ou l'oublier et perdre la protection). Tous
// les appels passent donc par `buildCreateBookingRpcParams` / `buildPromoteWaitlistRpcParams`
// (booking-guards.ts), qui lèvent une erreur si une garde est sautée sans expectFree.
// cancel_booking_atomic (GYM-432) : p_member_id doit venir du JWT et p_expected_status de la lecture
// serveur, jamais du corps ; `buildCancelBookingRpcParams` (cancel-booking/logic.ts) les fixe, et
// index.ts doit l'appeler à côté de la RPC.
//
// CE TEST échoue si le nom d'une de ces RPC apparaît, en littéral de chaîne, dans un fichier
// source (hors tests) qui n'est pas dans la liste blanche ci-dessous, ou si un site autorisé
// reçoit un objet littéral au lieu des paramètres construits, ou s'il n'est plus relié à son
// constructeur. Ajouter un site = l'ajouter ici ET prouver qu'il passe par le constructeur.
//
// LIMITES CONNUES :
//   · l'analyse est TEXTUELLE (pas d'AST) : un littéral de regex contenant une apostrophe ou un
//     guillemet, ou un gabarit imbriqué complexe, peut tromper le retrait des commentaires ;
//   · un nom de RPC construit dynamiquement (concaténation, variable) n'est pas vu ;
//   · la présence du constructeur est vérifiée PAR FICHIER, pas par site d'appel : un second
//     appel du même fichier qui contournerait le constructeur passerait si le fichier en appelle un ;
//   · seuls les fichiers .ts sont lus (ni .tsx, .js ni .mjs).
//
// LISTE BLANCHE (état au 16/12/2026, lu dans le dépôt) : fichier → RPC → fichier qui appelle
// le constructeur des paramètres.
//   create-booking/logic.ts      create_booking_atomic   (bookViaRpc : constructeur dans le même fichier)
//   admin-book-member/index.ts   create_booking_atomic   (params = adminRpcParams, dans admin-book-member/logic.ts)
//   mark-attendance/index.ts     create_booking_atomic   (params construits par runWalkin, mark-attendance/logic.ts)
//   confirm-waitlist/index.ts    promote_waitlist_atomic (params construits par decidePromotion, confirm-waitlist/logic.ts)
//   cancel-booking/index.ts      cancel_booking_atomic   (params construits par buildCancelBookingRpcParams, appelé dans index.ts ; GYM-432)
function eq(actual: unknown, expected: unknown): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`attendu : ${e}\n  obtenu  : ${a}`)
}

const FUNCTIONS_DIR = new URL('..', import.meta.url)

const RPCS = ['create_booking_atomic', 'promote_waitlist_atomic', 'cancel_booking_atomic'] as const

const ALLOWED: Record<string, { rpc: typeof RPCS[number]; builderIn: string; builder: string }> = {
  'create-booking/logic.ts': { rpc: 'create_booking_atomic', builderIn: 'create-booking/logic.ts', builder: 'buildCreateBookingRpcParams(' },
  'admin-book-member/index.ts': { rpc: 'create_booking_atomic', builderIn: 'admin-book-member/logic.ts', builder: 'buildCreateBookingRpcParams(' },
  'mark-attendance/index.ts': { rpc: 'create_booking_atomic', builderIn: 'mark-attendance/logic.ts', builder: 'buildCreateBookingRpcParams(' },
  'confirm-waitlist/index.ts': { rpc: 'promote_waitlist_atomic', builderIn: 'confirm-waitlist/logic.ts', builder: 'buildPromoteWaitlistRpcParams(' },
  'cancel-booking/index.ts': { rpc: 'cancel_booking_atomic', builderIn: 'cancel-booking/index.ts', builder: 'buildCancelBookingRpcParams(' },
}

async function sources(dir: URL, prefix = ''): Promise<string[]> {
  const out: string[] = []
  for await (const e of Deno.readDir(dir)) {
    const rel = prefix + e.name
    if (e.isDirectory) out.push(...await sources(new URL(e.name + '/', dir), rel + '/'))
    else if (e.name.endsWith('.ts') && !e.name.endsWith('_test.ts')) out.push(rel)
  }
  return out.sort()
}

// Le nom entre guillemets ou accents graves, dans le code (commentaires déjà retirés).
function literalRegex(rpc: string): RegExp {
  return new RegExp(`['"\`]${rpc}['"\`]`, 'g')
}

// Retire les commentaires `//` puis `/* */` en un seul passage qui connaît les chaînes
// ('...', "...", `...`) : un `//` dans une URL ou un `/*` dans `'image/*'` ne coupent rien, et un
// `/*` dans un commentaire `//` n'ouvre pas de bloc (recovery-redirect.ts:14).
function stripComments(text: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    const c = text[i]
    const n = text[i + 1]
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1
      while (j < text.length && text[j] !== c) j += text[j] === '\\' ? 2 : 1
      out += text.slice(i, j + 1)
      i = j + 1
    } else if (c === '/' && n === '/') {
      while (i < text.length && text[i] !== '\n') i++
    } else if (c === '/' && n === '*') {
      const end = text.indexOf('*/', i + 2)
      i = end === -1 ? text.length : end + 2
    } else {
      out += c
      i++
    }
  }
  return out
}

// Lit le code SANS commentaires (les commentaires citent souvent le nom entre accents graves).
async function read(rel: string): Promise<string> {
  return stripComments(await Deno.readTextFile(new URL(rel, FUNCTIONS_DIR)))
}

// `.rpc(` ou la forme typée `.rpc<T>(`, puis le nom ; le second argument ne doit pas ouvrir `{`.
function rpcCallRegex(rpc: string): RegExp {
  return new RegExp(`\\.rpc(?:<[^()]*>)?\\(\\s*['"\`]${rpc}['"\`]\\s*,\\s*(\\S)`, 'g')
}

Deno.test('stripComments : un /* dans un commentaire // ne mange pas le code qui suit', () => {
  const src = "// 1. l'AASA déclare `/dopamine/*` pour l'app\nconst a = 'create_booking_atomic'\n"
  eq(stripComments(src), "\nconst a = 'create_booking_atomic'\n")
})

Deno.test("stripComments : 'image/*' dans une chaîne est conservé, et le code après aussi", () => {
  const src = "const t = 'image/*'; const u = \"http://x.test/a\"; /* vrai */ const r = 'promote_waitlist_atomic'"
  eq(stripComments(src), "const t = 'image/*'; const u = \"http://x.test/a\";  const r = 'promote_waitlist_atomic'")
})

Deno.test('stripComments : un vrai bloc multi-ligne est retiré', () => {
  eq(stripComments('a /* x\n y */ b'), 'a  b')
})

Deno.test('forme typée .rpc<T>( détectée, objet littéral compris', () => {
  const re = () => rpcCallRegex('create_booking_atomic')
  eq([...("await admin.rpc<Foo>('create_booking_atomic', params)").matchAll(re())].map((m) => m[1]), ['p'])
  eq([...("await admin.rpc<Foo>('create_booking_atomic', { a: 1 })").matchAll(re())].map((m) => m[1]), ['{'])
  eq([...("await admin.rpc('create_booking_atomic', params)").matchAll(re())].length, 1)
})

Deno.test('create_booking_atomic, promote_waitlist_atomic et cancel_booking_atomic : appelées seulement depuis la liste blanche', async () => {
  const trouves: string[] = []
  for (const file of await sources(FUNCTIONS_DIR)) {
    const text = await read(file)
    for (const rpc of RPCS) {
      if (literalRegex(rpc).test(text)) {
        trouves.push(`${file}:${rpc}`)
        const allowed = ALLOWED[file]
        if (!allowed || allowed.rpc !== rpc) {
          throw new Error(`${file} appelle ${rpc} hors liste blanche : passer par le constructeur de paramètres de booking-guards.ts puis déclarer le site dans ce test`)
        }
      }
    }
  }
  // Liste blanche périmée : un site autorisé qui n'appelle plus rien doit en sortir.
  for (const [file, a] of Object.entries(ALLOWED)) {
    if (!trouves.includes(`${file}:${a.rpc}`)) throw new Error(`${file} est dans la liste blanche mais n'appelle plus ${a.rpc} : la retirer`)
  }
})

Deno.test('sites autorisés : jamais d\'objet littéral en paramètres, et constructeur appelé', async () => {
  for (const [file, a] of Object.entries(ALLOWED)) {
    const text = await read(file)
    for (const m of text.matchAll(rpcCallRegex(a.rpc))) {
      if (m[1] === '{') throw new Error(`${file} : ${a.rpc} reçoit un objet littéral, pas les paramètres du constructeur`)
    }
    if (!(await read(a.builderIn)).includes(a.builder)) {
      throw new Error(`${a.builderIn} n'appelle plus ${a.builder} : le site ${file} n'est plus protégé`)
    }
  }
})
