// POST /functions/v1/asaas-webhook — chamado pelo Asaas (verify_jwt = false).
// Autenticado pelo header `asaas-access-token`, comparado com ASAAS_WEBHOOK_TOKEN.
// Idempotente: eventos repetidos são ignorados por billing_events.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { BillingError, parseWebhook, safeEqual } from '../_shared/billing.ts'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method not allowed' })

  const expected = Deno.env.get('ASAAS_WEBHOOK_TOKEN')
  if (!expected) {
    console.error('asaas-webhook: ASAAS_WEBHOOK_TOKEN ausente')
    return json(503, { error: 'not configured' })
  }
  if (!safeEqual(req.headers.get('asaas-access-token') ?? '', expected)) {
    return json(401, { error: 'unauthorized' })
  }

  let event
  try {
    event = parseWebhook(await req.json())
  } catch (e) {
    // Corpo inválido: 200 para o Asaas não pausar a fila por um evento irrecuperável.
    console.warn('asaas-webhook: corpo inválido', e instanceof BillingError ? e.message : e)
    return json(200, { result: 'invalid' })
  }

  if (!event.subscriptionId) return json(200, { result: 'ignored' }) // cobrança avulsa, fora do escopo

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })
  const { data, error } = await admin.rpc('billing_apply_event', {
    p_event_id: event.eventId,
    p_event: event.event,
    p_subscription_id: event.subscriptionId,
    p_due_date: event.dueDate,
    p_payment_id: event.paymentId,
    p_value: event.value,
  })
  if (error) {
    // 500 faz o Asaas reenviar; o evento só é gravado se a transação concluir.
    console.error('asaas-webhook: falha ao aplicar evento', event.eventId, event.event, error.message)
    return json(500, { error: 'apply failed' })
  }
  if (data === 'unknown_subscription') console.warn('asaas-webhook: assinatura desconhecida', event.subscriptionId)
  return json(200, { result: data })
})
