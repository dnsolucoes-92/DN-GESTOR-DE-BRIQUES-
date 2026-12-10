import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createBusiness } from '../lib/api'
import { errorMessage } from '../lib/errors'
import { supabase } from '../lib/supabase'
import { Alert, Button, Field, Input } from '../components/ui'

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <p className="mb-6 text-center text-sm font-semibold tracking-wide text-brand-700 uppercase">Organizador de Briques</p>
        <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">{children}</div>
      </div>
    </div>
  )
}

export function LoginPage() {
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [info, setInfo] = useState<string>()

  const mutation = useMutation({
    mutationFn: async () => {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (error) throw error
      } else if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
        if (error) throw error
        setInfo('Se houver uma conta com este e-mail, enviamos um link para criar uma nova senha.')
      } else {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password })
        if (error) throw error
        if (!data.session) setInfo('Conta criada. Enviamos um e-mail de confirmação — confirme para entrar.')
      }
    },
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    setInfo(undefined)
    mutation.mutate()
  }

  return (
    <Shell>
      <h1 className="text-xl font-semibold">{mode === 'signin' ? 'Entrar' : mode === 'signup' ? 'Criar conta' : 'Recuperar senha'}</h1>
      <p className="mt-1 text-sm text-stone-500">Controle suas compras, estoque, vendas e dinheiro em um só lugar.</p>
      <form onSubmit={submit} className="mt-5 flex flex-col gap-4">
        <Field label="E-mail">{(id) => <Input id={id} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        {mode !== 'forgot' && (
          <Field label="Senha" hint={mode === 'signup' ? 'Pelo menos 6 caracteres.' : undefined}>
            {(id) => <Input id={id} type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />}
          </Field>
        )}
        {mutation.error && <Alert>{errorMessage(mutation.error)}</Alert>}
        {info && <Alert tone="success">{info}</Alert>}
        <Button type="submit" loading={mutation.isPending}>{mode === 'signin' ? 'Entrar' : mode === 'signup' ? 'Criar conta' : 'Enviar link'}</Button>
      </form>
      <div className="mt-4 flex flex-col gap-2 text-center text-sm">
        <button type="button" className="text-brand-700 hover:underline"
          onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); mutation.reset(); setInfo(undefined) }}>
          {mode === 'signin' ? 'Ainda não tem conta? Criar conta' : 'Já tem conta? Entrar'}
        </button>
        {mode === 'signin' && (
          <button type="button" className="text-stone-500 hover:underline" onClick={() => { setMode('forgot'); mutation.reset(); setInfo(undefined) }}>
            Esqueci minha senha
          </button>
        )}
      </div>
    </Shell>
  )
}

export function OnboardingPage() {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const mutation = useMutation({
    mutationFn: () => createBusiness(name.trim()),
    onSuccess: (id) => { localStorage.setItem('briques.business', id); qc.invalidateQueries({ queryKey: ['memberships'] }) },
  })
  return (
    <Shell>
      <h1 className="text-xl font-semibold">Vamos começar</h1>
      <p className="mt-1 text-sm text-stone-500">Dê um nome ao seu negócio. Você pode mudar depois.</p>
      <form onSubmit={(e) => { e.preventDefault(); mutation.mutate() }} className="mt-5 flex flex-col gap-4">
        <Field label="Nome do negócio">{(id) => <Input id={id} required maxLength={120} placeholder="Ex.: Briques do Zé" value={name} onChange={(e) => setName(e.target.value)} autoFocus />}</Field>
        {mutation.error && <Alert>{errorMessage(mutation.error)}</Alert>}
        <Button type="submit" loading={mutation.isPending} disabled={!name.trim()}>Criar negócio</Button>
        <button type="button" className="text-sm text-stone-500 hover:underline" onClick={() => supabase.auth.signOut()}>Sair</button>
      </form>
    </Shell>
  )
}

export function ResetPasswordPage({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string>()
  const mutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) throw error
    },
    onSuccess: onDone,
  })
  return (
    <Shell>
      <h1 className="text-xl font-semibold">Criar nova senha</h1>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => {
        e.preventDefault()
        if (password.length < 6) return setError('A senha deve ter pelo menos 6 caracteres.')
        if (password !== confirm) return setError('As senhas não conferem.')
        setError(undefined)
        mutation.mutate()
      }}>
        <Field label="Nova senha">{(id) => <Input id={id} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <Field label="Repita a nova senha">{(id) => <Input id={id} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field>
        {(error || mutation.error) && <Alert>{error ?? errorMessage(mutation.error)}</Alert>}
        <Button type="submit" loading={mutation.isPending}>Salvar nova senha</Button>
      </form>
    </Shell>
  )
}
