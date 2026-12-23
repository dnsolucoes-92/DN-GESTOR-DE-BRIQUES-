// POST /functions/v1/billing
//   { action: 'checkout', businessId, cpfCnpj?, name? } -> { invoiceUrl, dueDate, subscriptionId }
//   { action: 'cancel', businessId }                     -> { canceled: true }
// Requer JWT do usuário (verify_jwt = true). Só owner/admin do negócio (checado no servidor).
// O CPF/CNPJ vai direto ao Asaas e não é gravado no nosso banco.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { asaasBaseUrl, BillingError, cancelSubscription, createAsaasClient, startCheckout, type CheckoutDeps, type SubscriptionRow } from '../_shared/billing.ts'
import { corsHeaders, jsonResponse } from '../_shared/http.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return jsonResponse(405, { error: 'Método não permitido.' })

  const apiKey = Deno.env.get('ASAAS_API_KEY')
  if (!apiKey) {
    console.error('billing: ASAAS_API_KEY ausente')
    return jsonResponse(503, { error: 'Cobrança ainda não configurada. Tente novamente mais tarde.' })
  }

  const url = Deno.env.get('SUPABASE_URL')!
  const authHeader = req.headers.get('Authorization') ?? ''
  const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  })
  const { data: { user }, error: authError } = await userClient.auth.getUser()
  if (authError || !user) return jsonResponse(401, { error: 'Sessão inválida. Entre novamente.' })

  let body: { action?: unknown; businessId?: unknown; cpfCnpj?: unknown; name?: unknown }
  try { body = await req.json() } catch { return jsonResponse(400, { error: 'Requisição inválida.' }) }

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  try {
    const deps: CheckoutDeps = {
      asaas: createAsaasClient(fetch, asaasBaseUrl(apiKey, Deno.env.get('ASAAS_API_URL')), apiKey),
      now: new Date(),
      getRole: async (businessId, userId) => {
        const { data, error } = await admin.from('business_members').select('role')
          .eq('business_id', businessId).eq('user_id', userId).maybeSingle()
        if (error) throw error
        return data?.role ?? null
      },
      getBusinessName: async (businessId) => {
        const { data, error } = await admin.from('businesses').select('name').eq('id', businessId).single()
        if (error) throw error
        return data.name as string
      },
      getSubscription: async (businessId) => {
        const { data, error } = await admin.from('business_subscriptions')
          .select('status, trial_ends_at, paid_until, asaas_customer_id, asaas_subscription_id')
          .eq('business_id', businessId).maybeSingle()
        if (error) throw error
        return data as SubscriptionRow | null
      },
      linkSubscription: async (businessId, customerId, subscriptionId) => {
        const { error } = await admin.rpc('billing_link_subscription', {
          p_business_id: businessId, p_customer_id: customerId, p_subscription_id: subscriptionId,
        })
        if (error) throw error
      },
      getPlan: async () => {
        const { data, error } = await admin.from('billing_config').select('plan_name, plan_price').single()
        if (error) throw error
        return { name: data.plan_name as string, price: Number(data.plan_price) }
      },
      claimCheckout: async (businessId) => {
        const { data, error } = await admin.rpc('billing_claim_checkout', { p_business_id: businessId })
        if (error) throw error
        return data === true
      },
      releaseCheckout: async (businessId) => {
        const { error } = await admin.rpc('billing_release_checkout', { p_business_id: businessId })
        if (error) throw error
      },
      markCanceled: async (businessId) => {
        const { error } = await admin.from('business_subscriptions').update({ status: 'canceled' }).eq('business_id', businessId)
        if (error) throw error
      },
    }
    const businessId = String(body.businessId ?? '')
    if (body.action === 'cancel') {
      return jsonResponse(200, await cancelSubscription(deps, { businessId, userId: user.id }))
    }
    if (body.action !== undefined && body.action !== 'checkout') return jsonResponse(400, { error: 'Ação inválida.' })
    const result = await startCheckout(deps, {
      businessId,
      userId: user.id,
      userEmail: user.email ?? null,
      cpfCnpj: typeof body.cpfCnpj === 'string' ? body.cpfCnpj : null,
      name: typeof body.name === 'string' ? body.name : null,
    })
    return jsonResponse(200, result)
  } catch (e) {
    if (e instanceof BillingError) return jsonResponse(e.status, { error: e.message })
    console.error('billing: erro inesperado', e)
    return jsonResponse(500, { error: 'Não foi possível iniciar a assinatura agora. Tente novamente.' })
  }
})
