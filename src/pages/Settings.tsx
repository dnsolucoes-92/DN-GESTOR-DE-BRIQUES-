import { useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { addMember, createCategory, deleteCategory, listCategories, listMembers, removeMember, renameCategory, updateBusiness, updateMemberRole } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useBusiness } from '../lib/business'
import { errorMessage } from '../lib/errors'
import { ROLE_LABELS, type Role } from '../lib/types'
import { useInvalidateAll } from '../components/ops'
import { Alert, Button, Card, ErrorState, Field, Input, Loading, Modal, PageHeader, Select } from '../components/ui'
import { SetupWizard, Toggle } from '../components/SetupWizard'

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
  const [creating, setCreating] = useState(false)
  const rename = useMutation({ mutationFn: () => updateBusiness(business.id, { name: name.trim() }), onSuccess: invalidate })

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
      <Modules />
      <Categories />
      <Members />
      <Card>
        <h2 className="font-semibold">Outro negócio</h2>
        <p className="mt-1 mb-3 text-sm text-stone-500">Cada negócio tem estoque, vendas e dinheiro separados. Você troca entre eles no menu.</p>
        <Button variant="secondary" onClick={() => setCreating(true)}>Criar outro negócio</Button>
      </Card>
      <Modal open={creating} title="Novo negócio" onClose={() => setCreating(false)}>
        {creating && <SetupWizard onCancel={() => setCreating(false)} onCreated={async (id) => { await invalidate(); select(id); setCreating(false) }} />}
      </Modal>
    </div>
  )
}

type ModuleKey = 'module_expenses' | 'module_contacts'

function Modules() {
  const { business, modules, canAdmin } = useBusiness()
  const invalidate = useInvalidateAll()
  // Estado otimista: o interruptor responde na hora; volta atrás se o servidor recusar.
  const [pending, setPending] = useState<Partial<Record<ModuleKey, boolean>>>({})
  const save = useMutation({
    mutationFn: (v: { key: ModuleKey; value: boolean }) => updateBusiness(business.id, { [v.key]: v.value }),
    onMutate: (v) => setPending((p) => ({ ...p, [v.key]: v.value })),
    onSettled: async (_d, _e, v) => {
      await invalidate()
      setPending((p) => { const next = { ...p }; delete next[v.key]; return next })
    },
  })
  const value = (key: ModuleKey, current: boolean) => pending[key] ?? current
  return (
    <Card>
      <h2 className="font-semibold">O que você controla</h2>
      <p className="mt-1 mb-3 text-sm text-stone-500">
        Compras, vendas, estoque e o que falta receber/pagar estão sempre ligados. Desligar um módulo só o esconde do menu — nenhum dado é apagado.
      </p>
      <div className="flex flex-col gap-2">
        <Toggle label="Contatos" hint="Agenda de clientes e fornecedores com histórico." checked={value('module_contacts', modules.contacts)}
          disabled={!canAdmin || save.isPending} onChange={(v) => save.mutate({ key: 'module_contacts', value: v })} />
        <Toggle label="Despesas" hint="Gastos do negócio (frete, aluguel, anúncios) no resultado." checked={value('module_expenses', modules.expenses)}
          disabled={!canAdmin || save.isPending} onChange={(v) => save.mutate({ key: 'module_expenses', value: v })} />
      </div>
      {!canAdmin && <p className="mt-2 text-xs text-stone-500">Somente administradores podem alterar.</p>}
      {save.error && <div className="mt-2"><Alert>{errorMessage(save.error)}</Alert></div>}
    </Card>
  )
}

function Categories() {
  const { business, canAdmin, canOperate } = useBusiness()
  const invalidate = useInvalidateAll()
  const q = useQuery({ queryKey: ['categories', business.id], queryFn: () => listCategories(business.id) })
  const [newName, setNewName] = useState('')
  const [editing, setEditing] = useState<{ id: string; name: string }>()
  const add = useMutation({ mutationFn: () => createCategory(business.id, newName.trim()), onSuccess: () => { invalidate(); setNewName('') } })
  const rename = useMutation({ mutationFn: (v: { id: string; name: string }) => renameCategory(v.id, v.name.trim()), onSuccess: () => { invalidate(); setEditing(undefined) } })
  const remove = useMutation({ mutationFn: (id: string) => deleteCategory(id), onSuccess: invalidate })
  const error = add.error ?? rename.error ?? remove.error

  return (
    <Card>
      <h2 className="font-semibold">Categorias do estoque</h2>
      <p className="mt-1 mb-3 text-sm text-stone-500">Categorias em uso por mercadorias não podem ser excluídas, só renomeadas.</p>
      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && q.data.length === 0 && <p className="text-sm text-stone-500">Nenhuma categoria ainda.</p>}
      <ul className="divide-y divide-stone-100">
        {q.data?.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-2 py-2 text-sm">
            {editing?.id === c.id ? (
              <form className="flex flex-1 gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); rename.mutate(editing) }}>
                <Input aria-label={`Novo nome para ${c.name}`} value={editing.name} maxLength={60} autoFocus onChange={(e) => setEditing({ id: c.id, name: e.target.value })} />
                <Button type="submit" variant="secondary" loading={rename.isPending} disabled={!editing.name.trim()}>Salvar</Button>
                <Button type="button" variant="ghost" onClick={() => setEditing(undefined)}>Cancelar</Button>
              </form>
            ) : (
              <>
                <span className="truncate">{c.name}</span>
                {canAdmin && (
                  <div className="flex gap-1">
                    <Button variant="ghost" className="text-xs" onClick={() => { rename.reset(); setEditing({ id: c.id, name: c.name }) }}>Renomear</Button>
                    <Button variant="ghost" className="text-xs" disabled={remove.isPending}
                      onClick={() => window.confirm(`Excluir a categoria "${c.name}"?`) && remove.mutate(c.id)}>Excluir</Button>
                  </div>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      {canOperate && (
        <form className="mt-3 flex gap-2 border-t border-stone-200 pt-3" onSubmit={(e: FormEvent) => { e.preventDefault(); add.mutate() }}>
          <Input aria-label="Nova categoria" placeholder="Nova categoria" maxLength={60} value={newName} onChange={(e) => setNewName(e.target.value)} />
          <Button type="submit" variant="secondary" loading={add.isPending} disabled={!newName.trim()}>Adicionar</Button>
        </form>
      )}
      {error && <div className="mt-2"><Alert>{errorMessage(error)}</Alert></div>}
    </Card>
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
