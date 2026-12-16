// GYM-282 — LE GESTE GÉRANT « ENVOYER UN PUSH À UN MEMBRE », AVEC SON AUTORISATION.
//
// ═════════════════════════════════════════════════════════════════════════════════════
// POURQUOI CETTE FONCTION EXISTE PLUTÔT QU'UNE GARDE DE PLUS DANS send-notification
// ═════════════════════════════════════════════════════════════════════════════════════
// `send-notification` est un TUYAU — son propre commentaire le dit : « cette fonction est un
// tuyau appelé par d'autres ». Un tuyau ne devrait jamais être joignable publiquement, et
// l'autorisation n'est pas son travail : elle appartient à la fonction MÉTIER, qui seule sait
// ce qu'elle envoie et à qui.
//
// L'audit (#239) a montré qu'un appelant CLIENT existait — le dashboard, avec la clé anon et
// le JWT du gérant. Poser le secret partagé sur le tuyau l'aurait cassé, et aucune variante
// ne pouvait le sauver : un navigateur ne peut pas détenir un secret partagé sans le publier.
//
// Cette fonction est la réponse retenue (option 1). Elle garde `verify_jwt = true` — le JWT
// du gérant est ce qui l'identifie — et ajoute les trois vérifications qui manquaient.
//
// ─────────────────────────────────────────────────────────────────────────────────────
// 🔴 LE JETON PUSH EST RÉSOLU ICI, ET LE DASHBOARD NE LE VOIT PLUS
// ─────────────────────────────────────────────────────────────────────────────────────
// Avant, le dashboard LISAIT `profiles.push_token` puis le transmettait dans le corps de la
// requête. Deux problèmes, dont un seul saute aux yeux :
//   · le tuyau poussait un jeton fourni par le client — donc n'importe quel jeton ;
//   · et le navigateur manipulait une donnée qu'il n'a aucune raison de connaître.
// Le jeton ne quitte plus le serveur. Le dashboard envoie un IDENTIFIANT DE MEMBRE, ce qui
// est vérifiable ; un jeton, lui, ne l'est pas.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { notifier } from '../_shared/notify.ts'
import { sendPushWith } from './handler.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
  const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

  try {
    // Un corps non JSON lève ici et finit en INTERNAL, comme avant GYM-408.
    const corps = await req.json()

    // ⚠️ L'IDENTITÉ VIENT DU JETON, JAMAIS DU CORPS (règle de `switch_active_gym`, GYM-283).
    const authHeader = req.headers.get('Authorization') ?? ''
    const asCaller = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    })
    // Lu en SERVICE_ROLE : la RLS de `profiles` ne laisserait pas l'appelant lire la ligne
    // d'un AUTRE membre, et on veut les lectures sous le même régime.
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE)

    const r = await sendPushWith(corps, {
      async getUser() {
        const { data: { user } } = await asCaller.auth.getUser()
        return user ? { id: user.id } : null
      },
      async readCaller(userId) {
        // Une panne de lecture lève (→ INTERNAL) : elle ne doit pas se lire « pas gérant ».
        const { data, error } = await admin.from('profiles').select('role, gym_id').eq('id', userId).maybeSingle()
        if (error) throw new Error('profiles read failed')
        return data ? { role: (data.role as string | null) ?? null, gym_id: (data.gym_id as string | null) ?? null } : null
      },
      // ⚠️ `member_gyms`, PAS `profiles.gym_id` (salle ACTIVE du membre) : un membre de la
      // salle du gérant qui consulte une autre de ses salles doit rester joignable.
      async isMember(memberId, gymId) {
        const { data, error } = await admin
          .from('member_gyms')
          .select('member_id')
          .eq('member_id', memberId)
          .eq('gym_id', gymId)
          .maybeSingle()
        if (error) throw new Error('member_gyms read failed')
        return data !== null
      },
      // GYM-410 — revendication atomique (verrou consultatif + fenêtre de 30 s, dans la RPC).
      // Une panne lève (→ INTERNAL) : sans preuve qu'il n'y a pas de doublon, on n'envoie pas.
      async claim(senderId, gymId, memberId, body) {
        const { data, error } = await admin.rpc('claim_admin_push', {
          p_sender_id: senderId, p_gym_id: gymId, p_member_id: memberId, p_body: body,
        })
        if (error) throw new Error('claim_admin_push failed')
        return (data as string | null) ?? null
      },
      async release(claimId) {
        const { error } = await admin.from('admin_push_claims').delete().eq('id', claimId)
        if (error) throw new Error('admin_push_claims delete failed')
      },
      notify: (n) => notifier(admin, n),
    })
    if (r.status === 500) console.error('[admin-send-push] inbox write failed')
    return json(r.body, r.status)
  } catch (e) {
    // GYM-408 : le NOM seul. Le message d'une SyntaxError peut recopier un extrait du corps.
    console.error('[admin-send-push]', e instanceof Error ? e.name : 'unknown')
    return json({ error: true, code: 'INTERNAL' }, 500)
  }
})
