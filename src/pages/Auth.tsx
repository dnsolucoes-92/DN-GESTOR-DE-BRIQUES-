import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { LEGAL } from '../lib/legal'
import { errorMessage } from '../lib/errors'
import { supabase } from '../lib/supabase'
import { Alert, Button, Field, Input } from '../components/ui'
import { SetupWizard } from '../components/SetupWizard'

function Shell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <div className={`w-full ${wide ? 'max-w-md' : 'max-w-sm'}`}>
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
  const [accepted, setAccepted] = useState(false)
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
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          // Volta para o site que está em uso (precisa estar nas Redirect URLs do Supabase Auth).
          options: {
            emailRedirectTo: window.location.origin,
            // Registro do aceite (versão do texto); a data fica em auth.users.created_at.
            data: { terms_version: LEGAL.version, privacy_version: LEGAL.version },
          },
        })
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
      <p className="mt-1 text-sm text-stone-500">Para quem compra e revende: controle o que entra, o que sai, o lucro e quem ainda te deve.</p>
      <form onSubmit={submit} className="mt-5 flex flex-col gap-4">
        <Field label="E-mail">{(id) => <Input id={id} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        {mode !== 'forgot' && (
          <Field label="Senha" hint={mode === 'signup' ? 'Pelo menos 6 caracteres.' : undefined}>
            {(id) => <Input id={id} type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />}
          </Field>
        )}
        {mode === 'signup' && (
          <label className="flex items-start gap-2 text-sm text-stone-600">
            <input type="checkbox" required checked={accepted} onChange={(e) => setAccepted(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-brand-700" />
            <span>
              Li e aceito os <Link to="/termos" target="_blank" className="text-brand-700 underline">Termos de Uso</Link> e a{' '}
              <Link to="/privacidade" target="_blank" className="text-brand-700 underline">Política de Privacidade</Link>.
            </span>
          </label>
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
      <p className="mt-6 text-center text-xs text-stone-400">
        <Link to="/termos" className="hover:underline">Termos de Uso</Link> · <Link to="/privacidade" className="hover:underline">Privacidade</Link>
      </p>
    </Shell>
  )
}

export function OnboardingPage() {
  const qc = useQueryClient()
  return (
    <Shell wide>
      <SetupWizard onCreated={async (id) => {
        localStorage.setItem('briques.business', id)
        await qc.invalidateQueries({ queryKey: ['memberships'] })
      }} />
      <button type="button" className="mt-4 w-full text-sm text-stone-500 hover:underline" onClick={() => supabase.auth.signOut()}>Sair</button>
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
