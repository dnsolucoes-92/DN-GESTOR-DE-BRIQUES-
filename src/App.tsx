import type { ReactNode } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router'
import { Layout, MorePage } from './components/Layout'
import { EmptyState, ErrorState, LinkButton, Loading } from './components/ui'
import { useAuth } from './lib/auth'
import { BusinessProvider, useBusiness, useMemberships } from './lib/business'
import { isConfigured } from './lib/supabase'
import { LoginPage, OnboardingPage, ResetPasswordPage } from './pages/Auth'
import { ContactDetailPage, ContactsPage } from './pages/Contacts'
import { DashboardPage } from './pages/Dashboard'
import { ExpensesPage, FinancePage } from './pages/Finance'
import { InventoryDetailPage, InventoryListPage, InventoryNewPage } from './pages/Inventory'
import { PurchaseDetailPage, PurchaseFormPage, PurchaseListPage } from './pages/Purchases'
import { SaleDetailPage, SaleFormPage, SaleListPage } from './pages/Sales'
import { SettingsPage } from './pages/Settings'

/** Módulo desligado: a página some do menu; o acesso direto explica como ligar. */
function ModuleGate({ module, label, children }: { module: 'expenses' | 'contacts'; label: string; children: ReactNode }) {
  const { modules, canAdmin } = useBusiness()
  if (modules[module]) return children
  return (
    <EmptyState title={`${label} está desligado`}
      description={canAdmin ? 'Ligue este módulo em Configurações se quiser usá-lo. Nenhum dado é perdido ao ligar ou desligar.' : 'Peça a um administrador do negócio para ligar este módulo.'}
      action={canAdmin ? <LinkButton to="/configuracoes" variant="secondary">Ir para Configurações</LinkButton> : undefined} />
  )
}

function Authenticated() {
  const memberships = useMemberships()
  if (memberships.isLoading) return <Loading />
  if (memberships.error) return <div className="p-4"><ErrorState error={memberships.error} onRetry={() => memberships.refetch()} /></div>
  if (!memberships.data?.length) return <OnboardingPage />
  return (
    <BusinessProvider memberships={memberships.data}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<DashboardPage />} />
          <Route path="estoque" element={<InventoryListPage />} />
          <Route path="estoque/novo" element={<InventoryNewPage />} />
          <Route path="estoque/:id" element={<InventoryDetailPage />} />
          <Route path="compras" element={<PurchaseListPage />} />
          <Route path="compras/nova" element={<PurchaseFormPage />} />
          <Route path="compras/:id" element={<PurchaseDetailPage />} />
          <Route path="compras/:id/editar" element={<PurchaseFormPage />} />
          <Route path="vendas" element={<SaleListPage />} />
          <Route path="vendas/nova" element={<SaleFormPage />} />
          <Route path="vendas/:id" element={<SaleDetailPage />} />
          <Route path="vendas/:id/editar" element={<SaleFormPage />} />
          <Route path="financeiro" element={<FinancePage />} />
          <Route path="despesas" element={<ModuleGate module="expenses" label="Despesas"><ExpensesPage /></ModuleGate>} />
          <Route path="contatos" element={<ModuleGate module="contacts" label="Contatos"><ContactsPage /></ModuleGate>} />
          <Route path="contatos/:id" element={<ModuleGate module="contacts" label="Contatos"><ContactDetailPage /></ModuleGate>} />
          <Route path="configuracoes" element={<SettingsPage />} />
          <Route path="mais" element={<MorePage />} />
          <Route path="*" element={<p className="text-stone-500">Página não encontrada.</p>} />
        </Route>
      </Routes>
    </BusinessProvider>
  )
}

export default function App() {
  const { session, loading, recovering, finishRecovery } = useAuth()
  if (!isConfigured) {
    return <div className="p-6"><ErrorState error={new Error('Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no arquivo .env (veja o README).')} /></div>
  }
  if (loading) return <Loading />
  if (session && recovering) return <ResetPasswordPage onDone={finishRecovery} />
  return <BrowserRouter>{session ? <Authenticated key={session.user.id} /> : <LoginPage />}</BrowserRouter>
}
