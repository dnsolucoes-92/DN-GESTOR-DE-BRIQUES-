import { useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { addMember, createBusiness, listMembers, removeMember, renameBusiness, updateMemberRole } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useBusiness } from '../lib/business'
import { errorMessage } from '../lib/errors'
import { ROLE_LABELS, type Role } from '../lib/types'
import { useInvalidateAll } from '../components/ops'
import { Alert, Button, Card, ErrorState, Field, Input, Loading, PageHeader, Select } from '../components/ui'

const ROLE_HELP: Record<Role, string> = {
  owner: 'Controle total, inclusive dos membros.',
  admin: 'Opera tudo e gerencia operadores e leitores.',
  operator: 'Registra compras, vendas, estoque e financeiro.',
  viewer: 'Apenas consulta.',
}

export function SettingsPage() {
  const { business, role, canAdmin, select } = useBusiness()
  const { session } = useAuth()
  const invalidate = useInvalidateAll()
  const [name, setName] = useState(business.name)
  const [newBiz, setNewBiz] = useState('')
  const rename = useMutation({ mutationFn: () => renameBusiness(business.id, name.trim()), onSuccess: invalidate })
  const create = useMutation({ mutationFn: () => createBusiness(newBiz.trim()), onSuccess: async (id) => { await invalidate(); select(id); setNewBiz('') } })

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <PageHeader title="Configurações" subtitle={`Você entrou como ${session?.user.email} · ${ROLE_LABELS[role]}`} />
      <Card>
        <h2 className="mb-3 font-semibold">Negócio</h2>
        <form className="flex items-end gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); rename.mutate() }}>
          <div className="flex-1"><Field label="Nome">{(id) => <Input id={id} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} disabled={!canAdmin} />}</Field></div>
          {canAdmin && <Button type="submit" variant="secondary" loading={rename.isPending} disabled={!name.trim() || name.trim() === business.name}>Salvar</Button>}
        </form>
        {rename.error && <div className="mt-2"><Alert>{errorMessage(rename.error)}</Alert></div>}
        {rename.isSuccess && <p className="mt-2 text-sm text-emerald-700">Nome atualizado.</p>}
      </Card>
      <Members />
      <Card>
        <h2 className="mb-3 font-semibold">Criar outro negócio</h2>
        <form className="flex items-end gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); create.mutate() }}>
          <div className="flex-1"><Field label="Nome do novo negócio">{(id) => <Input id={id} value={newBiz} maxLength={120} onChange={(e) => setNewBiz(e.target.value)} />}</Field></div>
          <Button type="submit" variant="secondary" loading={create.isPending} disabled={!newBiz.trim()}>Criar</Button>
        </form>
        {create.error && <div className="mt-2"><Alert>{errorMessage(create.error)}</Alert></div>}
      </Card>
    </div>
  )
}

function Members() {
  const { business, role, canAdmin } = useBusiness()
  const { session } = useAuth()
  const invalidate = useInvalidateAll()
  const q = useQuery({ queryKey: ['members', business.id], queryFn: () => listMembers(business.id) })
  const [email, setEmail] = useState('')
  const [newRole, setNewRole] = useState<Role>('operator')
  const assignable: Role[] = role === 'owner' ? ['owner', 'admin', 'operator', 'viewer'] : ['operator', 'viewer']
  const add = useMutation({ mutationFn: () => addMember(business.id, email.trim(), newRole), onSuccess: () => { invalidate(); setEmail('') } })
  const change = useMutation({ mutationFn: (v: { userId: string; role: Role }) => updateMemberRole(business.id, v.userId, v.role), onSuccess: invalidate })
  const remove = useMutation({ mutationFn: (userId: string) => removeMember(business.id, userId), onSuccess: invalidate })
  const actionError = change.error ?? remove.error

  return (
    <Card>
      <h2 className="mb-3 font-semibold">Pessoas com acesso</h2>
      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      <ul className="divide-y divide-stone-100">
        {q.data?.map((m) => {
          const isMe = m.user_id === session?.user.id
          const canManage = canAdmin && !isMe && (role === 'owner' || (m.role !== 'owner' && m.role !== 'admin'))
          return (
            <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <div className="min-w-0"><p className="truncate">{m.email}{isMe && ' (você)'}</p><p className="text-xs text-stone-500">{ROLE_HELP[m.role]}</p></div>
              <div className="flex items-center gap-2">
                {canManage ? (
                  <Select aria-label={`Papel de ${m.email}`} className="w-auto" value={m.role} disabled={change.isPending}
                    onChange={(e) => change.mutate({ userId: m.user_id, role: e.target.value as Role })}>
                    {assignable.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                  </Select>
                ) : <span className="text-stone-600">{ROLE_LABELS[m.role]}</span>}
                {(canManage || isMe) && (
                  <Button variant="ghost" className="text-xs" disabled={remove.isPending}
                    onClick={() => window.confirm(isMe ? 'Sair deste negócio?' : `Remover ${m.email}?`) && remove.mutate(m.user_id)}>
                    {isMe ? 'Sair' : 'Remover'}
                  </Button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      {actionError && <div className="mt-2"><Alert>{errorMessage(actionError)}</Alert></div>}
      {canAdmin && (
        <form className="mt-4 flex flex-col gap-3 border-t border-stone-200 pt-4 sm:flex-row sm:items-end" onSubmit={(e: FormEvent) => { e.preventDefault(); add.mutate() }}>
          <div className="flex-1"><Field label="Adicionar pessoa (e-mail da conta)" hint="A pessoa precisa ter criado uma conta no app.">{(id) => <Input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field></div>
          <Select aria-label="Papel" className="sm:w-44" value={newRole} onChange={(e) => setNewRole(e.target.value as Role)}>
            {assignable.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </Select>
          <Button type="submit" loading={add.isPending} disabled={!email.trim()}>Adicionar</Button>
        </form>
      )}
      {add.error && <div className="mt-2"><Alert>{errorMessage(add.error)}</Alert></div>}
    </Card>
  )
}
