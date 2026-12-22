import { createClient } from 'npm:@supabase/supabase-js@2.106.0'
import { corsHeaders } from 'npm:@supabase/supabase-js@2.106.0/cors'

// Exclui de vez um usuário que NUNCA lançou nada. Quem já lançou algo só
// pode ser desativado, para o nome continuar no histórico.

function readDefaultKey(jsonVariable: string, legacyVariable: string) {
  const keysJson = Deno.env.get(jsonVariable)
  if (keysJson) {
    const keys = JSON.parse(keysJson) as Record<string, string>
    const key = keys.default ?? Object.values(keys)[0]
    if (key) return key
  }

  return Deno.env.get(legacyVariable)
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { headers: corsHeaders, status })
}

async function exists(query: PromiseLike<{ count: number | null; error: unknown }>) {
  const { count, error } = await query
  if (error) throw error
  return (count ?? 0) > 0
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return jsonResponse({ ok: true })
  if (request.method !== 'POST') return jsonResponse({ error: 'Método não permitido.' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const publishableKey = readDefaultKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY')
  const secretKey = readDefaultKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')
  const authorization = request.headers.get('Authorization')

  if (!supabaseUrl || !publishableKey || !secretKey) {
    return jsonResponse({ error: 'A função não possui as credenciais necessárias.' }, 500)
  }
  if (!authorization?.startsWith('Bearer ')) return jsonResponse({ error: 'Sessão inválida.' }, 401)

  const callerClient = createClient(supabaseUrl, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: authorization } },
  })
  const adminClient = createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const {
    data: { user: caller },
    error: callerError,
  } = await callerClient.auth.getUser()
  if (callerError || !caller) return jsonResponse({ error: 'Sessão inválida.' }, 401)

  const { data: callerProfile } = await adminClient
    .from('profiles')
    .select('enabled, account_id, role, access_profiles(is_admin)')
    .eq('id', caller.id)
    .single()
  const callerIsAdmin =
    (callerProfile?.access_profiles as { is_admin?: boolean } | null)?.is_admin ?? callerProfile?.role === 'admin'
  if (!callerProfile?.enabled || !callerIsAdmin) {
    return jsonResponse({ error: 'Somente administradores podem excluir usuários.' }, 403)
  }

  let userId = ''
  try {
    const body = (await request.json()) as { userId?: unknown }
    userId = typeof body.userId === 'string' ? body.userId : ''
  } catch {
    return jsonResponse({ error: 'Corpo da requisição inválido.' }, 400)
  }
  if (!userId) return jsonResponse({ error: 'Usuário inválido.' }, 400)
  if (userId === caller.id) return jsonResponse({ error: 'Você não pode excluir o próprio acesso.' }, 400)

  const { data: target } = await adminClient
    .from('profiles')
    .select('id, account_id, enabled, access_profiles(is_admin)')
    .eq('id', userId)
    .maybeSingle()
  if (!target || target.account_id !== callerProfile.account_id) {
    return jsonResponse({ error: 'Usuário não encontrado.' }, 404)
  }

  try {
    const hasRecords =
      (await exists(adminClient.from('batches').select('id', { count: 'exact', head: true }).eq('created_by', userId))) ||
      (await exists(adminClient.from('stock_movements').select('id', { count: 'exact', head: true }).eq('created_by', userId))) ||
      (await exists(adminClient.from('stock_audits').select('id', { count: 'exact', head: true }).eq('created_by', userId))) ||
      (await exists(adminClient.from('batch_edit_logs').select('id', { count: 'exact', head: true }).eq('edited_by', userId)))
    if (hasRecords) {
      return jsonResponse(
        { error: 'Essa pessoa já fez lançamentos: o nome precisa continuar no histórico. Desative o acesso em vez de excluir.' },
        409,
      )
    }

    if ((target.access_profiles as { is_admin?: boolean } | null)?.is_admin && target.enabled) {
      const { data: admins } = await adminClient
        .from('profiles')
        .select('id, access_profiles!inner(is_admin)')
        .eq('account_id', callerProfile.account_id)
        .eq('enabled', true)
        .eq('access_profiles.is_admin', true)
      if ((admins ?? []).filter((a) => a.id !== userId).length < 1) {
        return jsonResponse({ error: 'O sistema precisa de pelo menos um administrador ativo.' }, 409)
      }
    }
  } catch {
    return jsonResponse({ error: 'Não foi possível verificar os lançamentos do usuário.' }, 500)
  }

  const { error: deleteError } = await adminClient.auth.admin.deleteUser(userId)
  if (deleteError) return jsonResponse({ error: deleteError.message }, 400)

  return jsonResponse({ ok: true })
})
