import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router'
import { createContact, getContact, listContacts, listPurchases, listSales, updateContact } from '../lib/api'
import { useBusiness } from '../lib/business'
import { formatDate } from '../lib/dates'
import { errorMessage } from '../lib/errors'
import type { Contact } from '../lib/types'
import { StatusBadge, useInvalidateAll } from '../components/ops'
import { Alert, Button, Card, EmptyState, ErrorState, Field, Input, LimitNotice, Loading, Modal, Money, PageHeader, Textarea } from '../components/ui'

export function ContactsPage() {
  const { business, canOperate } = useBusiness()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Contact | 'new' | null>(null)
  const q = useQuery({ queryKey: ['contacts', business.id], queryFn: () => listContacts(business.id) })
  const items = useMemo(() => {
    const t = search.trim().toLowerCase()
    return (q.data ?? []).filter((c) => !t || c.name.toLowerCase().includes(t) || c.phone?.includes(t))
  }, [q.data, search])

  return (
    <div>
      <PageHeader title="Contatos" subtitle="Compradores e fornecedores" actions={canOperate && <Button onClick={() => setEditing('new')}>Novo contato</Button>} />
      <Input type="search" aria-label="Buscar" placeholder="Buscar por nome ou telefone" className="mb-4 max-w-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data?.length === 0 && <EmptyState title="Nenhum contato" description="Contatos são opcionais. Cadastre quem compra ou vende com você para acompanhar o histórico." />}
      {items.length > 0 && (
        <ul className="divide-y divide-stone-100 rounded-2xl bg-white shadow-card">
          {items.map((c) => (
            <li key={c.id}><Link to={`/contatos/${c.id}`} className="flex justify-between gap-3 px-4 py-3 hover:bg-stone-50"><span className="font-medium">{c.name}</span><span className="text-sm text-stone-500">{c.phone}</span></Link></li>
          ))}
        </ul>
      )}
      {q.data && <LimitNotice count={q.data.length} />}
      {editing && <ContactModal contact={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function ContactModal({ contact, onClose }: { contact?: Contact; onClose: () => void }) {
  const { business } = useBusiness()
  const invalidate = useInvalidateAll()
  const [form, setForm] = useState({ name: contact?.name ?? '', phone: contact?.phone ?? '', notes: contact?.notes ?? '' })
  const mutation = useMutation({
    mutationFn: async () => {
      const data = { name: form.name.trim(), phone: form.phone.trim() || null, notes: form.notes.trim() || null }
      if (contact) await updateContact(contact.id, data)
      else await createContact(business.id, data)
    },
    onSuccess: () => { invalidate(); onClose() },
  })
  return (
    <Modal open onClose={onClose} title={contact ? 'Editar contato' : 'Novo contato'}>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); mutation.mutate() }} className="flex flex-col gap-4">
        <Field label="Nome">{(id) => <Input id={id} required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />}</Field>
        <Field label="Telefone" optional>{(id) => <Input id={id} type="tel" maxLength={40} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />}</Field>
        <Field label="Observações" optional>{(id) => <Textarea id={id} maxLength={2000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />}</Field>
        {mutation.error && <Alert>{errorMessage(mutation.error)}</Alert>}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={mutation.isPending} disabled={!form.name.trim()}>Salvar</Button>
        </div>
      </form>
    </Modal>
  )
}

export function ContactDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { business, canOperate } = useBusiness()
  const invalidate = useInvalidateAll()
  const [editing, setEditing] = useState(false)
  const c = useQuery({ queryKey: ['contact', id], queryFn: () => getContact(id) })
  const sales = useQuery({ queryKey: ['sales', business.id, 'contact', id], queryFn: () => listSales(business.id, { contactId: id }) })
  const purchases = useQuery({ queryKey: ['purchases', business.id, 'contact', id], queryFn: () => listPurchases(business.id, { contactId: id }) })
  const archive = useMutation({ mutationFn: () => updateContact(id, { archived_at: new Date().toISOString() }), onSuccess: () => { invalidate(); navigate('/contatos', { replace: true }) } })

  if (c.isLoading) return <Loading />
  if (c.error || !c.data) return <ErrorState error={c.error} onRetry={() => c.refetch()} />
  const myPurchases = purchases.data ?? []
  const history = [
    ...(sales.data ?? []).map((s) => ({ id: s.id, kind: 'Venda', date: s.sale_date, total: s.total, status: s.status, balance: s.balance, link: `/vendas/${s.id}` })),
    ...myPurchases.map((p) => ({ id: p.id, kind: 'Compra', date: p.purchase_date, total: p.total, status: p.status, balance: p.balance, link: `/compras/${p.id}` })),
  ].sort((a, b) => b.date.localeCompare(a.date))

  return (
    <div className="max-w-3xl">
      <PageHeader title={c.data.name} subtitle={c.data.phone} back="/contatos"
        actions={canOperate && <>
          <Button variant="ghost" loading={archive.isPending} onClick={() => window.confirm('Arquivar este contato? O histórico das operações é mantido.') && archive.mutate()}>Arquivar</Button>
          <Button variant="secondary" onClick={() => setEditing(true)}>Editar</Button>
        </>} />
      {archive.error && <div className="mb-3"><Alert>{errorMessage(archive.error)}</Alert></div>}
      {c.data.notes && <Card className="mb-4"><p className="text-sm whitespace-pre-line">{c.data.notes}</p></Card>}
      <Card>
        <h2 className="mb-2 font-semibold">Negociações</h2>
        {(sales.isLoading || purchases.isLoading) && <Loading />}
        {history.length === 0 && !sales.isLoading && <p className="text-sm text-stone-500">Nenhuma negociação com este contato.</p>}
        <ul className="divide-y divide-stone-100">
          {history.map((h) => (
            <li key={h.id}><Link to={h.link} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span>{h.kind} · {formatDate(h.date)}</span>
              <span className="flex items-center gap-2"><Money value={h.total} /><StatusBadge status={h.status} balance={h.balance} /></span>
            </Link></li>
          ))}
        </ul>
      </Card>
      {editing && <ContactModal contact={c.data} onClose={() => setEditing(false)} />}
    </div>
  )
}
