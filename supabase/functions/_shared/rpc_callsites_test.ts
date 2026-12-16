// GYM-428 — GARDE-FOU DES SITES D'APPEL DE `create_booking_atomic` ET `promote_waitlist_atomic`.
//
//     deno test --allow-read --no-check supabase/functions/_shared/rpc_callsites_test.ts
//
// POURQUOI. Ces deux RPC portent `p_expect_free` : c'est lui qui rejoue sous verrou la gratuité
// décidée côté Edge Function. Un site d'appel qui construit ses paramètres à la main peut
// lever des gardes sans `p_expect_free = true` (ou l'oublier et perdre la protection). Tous
// les appels passent donc par `buildCreateBookingRpcParams` / `buildPromoteWaitlistRpcParams`
// (booking-guards.ts), qui lèvent une erreur si une garde est sautée sans expectFree.
//
// CE TEST échoue si le nom d'une de ces RPC apparaît, en littéral de chaîne, dans un fichier
// source (hors tests) qui n'est pas dans la liste blanche ci-dessous, ou si un site autorisé
// reçoit un objet littéral au lieu des paramètres construits, ou s'il n'est plus relié à son
// constructeur. Ajouter un site = l'ajouter ici ET prouver qu'il passe par le constructeur.
//
// LISTE BLANCHE (état au 16/12/2026, lu dans le dépôt) : fichier → RPC → fichier qui appelle
// le constructeur des paramètres.
//   create-booking/logic.ts      create_booking_atomic   (bookViaRpc : constructeur dans le même fichier)
//   admin-book-member/index.ts   create_booking_atomic   (params = adminRpcParams, dans admin-book-member/logic.ts)
//   mark-attendance/index.ts     create_booking_atomic   (params construits par runWalkin, mark-attendance/logic.ts)
//   confirm-waitlist/index.ts    promote_waitlist_atomic (params construits par decidePromotion, confirm-waitlist/logic.ts)
const FUNCTIONS_DIR = new URL('..', import.meta.url)

const RPCS = ['create_booking_atomic', 'promote_waitlist_atomic'] as const

const ALLOWED: Record<string, { rpc: typeof RPCS[number]; builderIn: string; builder: string }> = {
  'create-booking/logic.ts': { rpc: 'create_booking_atomic', builderIn: 'create-booking/logic.ts', builder: 'buildCreateBookingRpcParams(' },
  'admin-book-member/index.ts': { rpc: 'create_booking_atomic', builderIn: 'admin-book-member/logic.ts', builder: 'buildCreateBookingRpcParams(' },
  'mark-attendance/index.ts': { rpc: 'create_booking_atomic', builderIn: 'mark-attendance/logic.ts', builder: 'buildCreateBookingRpcParams(' },
  'confirm-waitlist/index.ts': { rpc: 'promote_waitlist_atomic', builderIn: 'confirm-waitlist/logic.ts', builder: 'buildPromoteWaitlistRpcParams(' },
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

// Lit le code SANS commentaires (les commentaires citent souvent le nom entre accents graves).
// `//` n'est retiré qu'en début de ligne ou après un espace : une URL dans une chaîne reste intacte.
async function read(rel: string): Promise<string> {
  const text = await Deno.readTextFile(new URL(rel, FUNCTIONS_DIR))
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
}

Deno.test('create_booking_atomic et promote_waitlist_atomic : appelées seulement depuis la liste blanche', async () => {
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
    // `.rpc(` puis le nom ; le second argument ne doit pas ouvrir un objet littéral `{`.
    const re = new RegExp(`\\.rpc\\(\\s*['"\`]${a.rpc}['"\`]\\s*,\\s*(\\S)`, 'g')
    for (const m of text.matchAll(re)) {
      if (m[1] === '{') throw new Error(`${file} : ${a.rpc} reçoit un objet littéral, pas les paramètres du constructeur`)
    }
    if (!(await read(a.builderIn)).includes(a.builder)) {
      throw new Error(`${a.builderIn} n'appelle plus ${a.builder} : le site ${file} n'est plus protégé`)
    }
  }
})
