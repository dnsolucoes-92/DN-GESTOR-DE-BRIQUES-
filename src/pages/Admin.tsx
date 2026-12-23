import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Alert, Button, Card, ErrorState, Field, Input, Loading, MoneyInput, PageHeader, SectionTitle, Stat } from '../components/ui'
import { getAdminOverview, isPlatformAdmin, updatePlan } from '../lib/api'
import { formatDateTime } from '../lib/dates'
import { errorMessage } from '../lib/errors'
import { centsToDecimal, formatCents, parseMoneyToCents } from '../lib/money'
import { supabase } from '../lib/supabase'
import type { AdminOverview } from '../lib/types'

const brl = (n: number | string) => formatCents(Math.round(Number(n) * 100))
const RESULT_LABEL: Record<string, string> = {
  ok: 'aplicado', duplicate: 'repetido', ignored: 'ignorado', invalid: 'inválido',
  unknown_subscription: 'assinatura desconhecida', underpaid: 'valor abaixo do plano',
}

/**
 * Painel da PLATAFORMA (não do negócio). A interface só esconde a tela de quem não é
 * admin; quem decide é o servidor (admin_overview/admin_update_plan recusam os demais).
 */
export function AdminPage() {
  const admin = useQuery({ queryKey: ['is-platform-admin'], queryFn: isPlatformAdmin })
  const overview = useQuery({ queryKey: ['admin-overview'], queryFn: getAdminOverview, enabled: admin.data === true, staleTime: 60_000, refetchOnWindowFocus: false })

  if (admin.isLoading) return <Loading />
  if (admin.error) return <ErrorState error={admin.error} onRetry={() => admin.refetch()} />
  if (!admin.data) return <p className="text-stone-600">Página não encontrada.</p>
  if (overview.isLoading) return <Loading />
  if (overview.error || !overview.data) return <ErrorState error={overview.error} onRetry={() => overview.refetch()} />
  const o = overview.data

  return (
    <div>
      <PageHeader title="Administração da plataforma" subtitle={<>Números agregados. Os dados financeiros dos assinantes não aparecem aqui. Atualizado em {formatDateTime(o.generated_at)}.</>}
        actions={<Button variant="secondary" loading={overview.isFetching} onClick={() => overview.refetch()}>Atualizar</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Contas" value={o.users_total} hint={`${o.users_last_30d} nos últimos 30 dias`} />
        <Stat label="Negócios" value={o.businesses_total} />
        <Stat label="Receita mensal contratada" value={brl(o.mrr_contracted)} hint={`${o.subscriptions.active} assinaturas pagas`} />
        <Stat label="Recebido (30 dias)" value={brl(o.revenue_received_30d)} hint={`total ${brl(o.revenue_received_total)}`} />
      </div>
      <Card className="mb-4">
        <SectionTitle>Assinaturas</SectionTitle>
        <dl className="grid grid-cols-3 gap-3 text-sm md:grid-cols-6">
          {([['Pagas', o.subscriptions.active], ['Em teste', o.subscriptions.trialing], ['Carência', o.subscriptions.grace],
            ['Inadimplentes', o.subscriptions.past_due], ['Canceladas', o.subscriptions.canceled], ['Estornos', o.refunds_total]] as const).map(([k, v]) => (
            <div key={k}><dt className="text-stone-600">{k}</dt><dd className="text-lg font-bold tabular">{v}</dd></div>
          ))}
        </dl>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <EventsCard title="Falhas de processamento" events={o.failed_events} empty="Nenhuma falha registrada." />
        <EventsCard title="Eventos de cobrança recentes" events={o.recent_events} empty="Nenhum evento recebido ainda." />
      </div>
      <PlanCard plan={o.plan} />
      <Card className="mt-4">
        <SectionTitle>Auditoria administrativa</SectionTitle>
        <ul className="divide-y divide-stone-100 text-sm">
          {o.audit.map((a, idx) => (
            <li key={idx} className="flex justify-between gap-3 py-2"><span>{a.action === 'update_plan' ? 'Plano alterado' : 'Painel consultado'}{a.reason && ` · ${a.reason}`}</span><span className="text-stone-500">{formatDateTime(a.created_at)}</span></li>
          ))}
        </ul>
      </Card>
    </div>
  )
}

function EventsCard({ title, events, empty }: { title: string; events: AdminOverview['recent_events']; empty: string }) {
  return (
    <Card>
      <SectionTitle>{title}</SectionTitle>
      {events.length === 0 ? <p className="text-sm text-stone-600">{empty}</p> : (
        <ul className="divide-y divide-stone-100 text-sm">
          {events.map((e) => (
            <li key={e.id} className="flex justify-between gap-3 py-2">
              <span className="min-w-0 break-words">{e.event}<span className="block text-[13px] text-stone-500">{RESULT_LABEL[e.result ?? ''] ?? e.result ?? '—'}</span></span>
              <span className="shrink-0 text-stone-500">{formatDateTime(e.received_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function PlanCard({ plan }: { plan: AdminOverview['plan'] }) {
  const qc = useQueryClient()
  const aal = useQuery({ queryKey: ['aal'], queryFn: async () => (await supabase.auth.mfa.getAuthenticatorAssuranceLevel()).data })
  const [price, setPrice] = useState(String(plan.price).replace('.', ','))
  const [trial, setTrial] = useState(String(plan.trial_days))
  const [grace, setGrace] = useState(String(plan.grace_days))
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const m = useMutation({
    mutationFn: (v: { price: string; trial: number; grace: number }) => updatePlan(v.price, v.trial, v.grace, reason.trim()),
    onSuccess: () => { setReason(''); qc.invalidateQueries() },
  })
  function submit(e: FormEvent) {
    e.preventDefault()
    const cents = parseMoneyToCents(price)
    const t = Number(trial), g = Number(grace)
    if (!cents || cents <= 0) return setError('Preço inválido.')
    if (!Number.isInteger(t) || t < 0 || t > 90 || !Number.isInteger(g) || g < 0 || g > 30) return setError('Teste: 0 a 90 dias; carência: 0 a 30 dias.')
    if (reason.trim().length < 5) return setError('Explique o motivo (mínimo 5 caracteres).')
    setError('')
    m.mutate({ price: centsToDecimal(cents), trial: t, grace: g })
  }
  return (
    <Card className="mt-4">
      <SectionTitle>Plano</SectionTitle>
      <p className="mb-3 text-sm text-stone-600">Vale para novas assinaturas e para o cálculo de acesso. Assinaturas já criadas no Asaas mantêm o valor contratado lá.</p>
      {aal.data?.currentLevel !== 'aal2' ? <MfaGate onDone={() => aal.refetch()} /> : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Preço mensal">{(id) => <MoneyInput id={id} value={price} onChange={(e) => setPrice(e.target.value)} />}</Field>
            <Field label="Dias de teste">{(id) => <Input id={id} inputMode="numeric" value={trial} onChange={(e) => setTrial(e.target.value)} />}</Field>
            <Field label="Dias de carência">{(id) => <Input id={id} inputMode="numeric" value={grace} onChange={(e) => setGrace(e.target.value)} />}</Field>
          </div>
          <Field label="Motivo da alteração">{(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />}</Field>
          {(error || m.error) && <Alert>{error || errorMessage(m.error)}</Alert>}
          {m.isSuccess && <Alert tone="success">Plano atualizado e registrado na auditoria.</Alert>}
          <Button type="submit" loading={m.isPending} className="self-start">Salvar plano</Button>
        </form>
      )}
    </Card>
  )
}

/** Segundo fator (TOTP): cadastra o aplicativo autenticador uma vez e confirma o código a cada sessão. */
function MfaGate({ onDone }: { onDone: () => void }) {
  const factors = useQuery({ queryKey: ['mfa-factors'], queryFn: async () => {
    const { data, error } = await supabase.auth.mfa.listFactors()
    if (error) throw error
    return data.totp.filter((f) => f.status === 'verified')
  } })
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null)
  const [code, setCode] = useState('')
  const start = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `admin-${Date.now()}` })
      if (error) throw error
      return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret }
    },
    onSuccess: setEnroll,
  })
  const verify = useMutation({
    mutationFn: async (factorId: string) => {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() })
      if (error) throw error
    },
    onSuccess: onDone,
  })
  if (factors.isLoading) return <Loading rows={1} />
  if (factors.error) return <ErrorState error={factors.error} />
  const factorId = enroll?.id ?? factors.data?.[0]?.id
  return (
    <div className="flex flex-col gap-3">
      <Alert tone="info">Alterar o plano exige o segundo fator (código de um aplicativo autenticador).</Alert>
      {!factorId && !enroll && <Button variant="secondary" className="self-start" loading={start.isPending} onClick={() => start.mutate()}>Configurar aplicativo autenticador</Button>}
      {enroll && (
        <div className="flex flex-col items-start gap-2 text-sm">
          <p>Escaneie com o Google Authenticator, Authy ou similar:</p>
          <img src={enroll.qr} alt="QR code para o aplicativo autenticador" className="size-44 rounded-lg bg-white p-2 ring-1 ring-stone-200" />
          <p className="text-stone-600">Ou digite a chave: <code className="break-all">{enroll.secret}</code></p>
        </div>
      )}
      {factorId && (
        <form onSubmit={(e) => { e.preventDefault(); verify.mutate(factorId) }} className="flex items-end gap-2">
          <Field label="Código de 6 dígitos">{(id) => <Input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} />}</Field>
          <Button type="submit" loading={verify.isPending} disabled={code.trim().length !== 6}>Confirmar</Button>
        </form>
      )}
      {(start.error || verify.error) && <Alert>{errorMessage(start.error ?? verify.error)}</Alert>}
    </div>
  )
}
