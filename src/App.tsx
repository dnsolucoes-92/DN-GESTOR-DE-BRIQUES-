import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router'
import { Layout, MorePage } from './components/Layout'
import { ModuleGate } from './components/ModuleGate'
import { ErrorState, Loading } from './components/ui'
import { useAuth } from './lib/auth'
import { BusinessProvider, useMemberships } from './lib/business'
import { isConfigured } from './lib/supabase'
import { LoginPage, OnboardingPage, ResetPasswordPage } from './pages/Auth'
import { LandingPage } from './pages/Landing'
import { PrivacyPage, TermsPage } from './pages/Legal'
import { ContactDetailPage, ContactsPage } from './pages/Contacts'
import { DashboardPage } from './pages/Dashboard'
import { FinancePage } from './pages/Finance'
import { InventoryDetailPage, InventoryListPage, InventoryNewPage } from './pages/Inventory'
import { MovementsPage } from './pages/Movements'
import { OpportunitiesListPage, OpportunityDetailPage, OpportunityFormPage } from './pages/Opportunities'
import { AdminPage } from './pages/Admin'
import { PurchaseDetailPage, PurchaseFormPage } from './pages/Purchases'
import { SaleDetailPage, SaleFormPage } from './pages/Sales'
import { SettingsPage } from './pages/Settings'

function RedirectKeepingQuery({ to }: { to: string }) {
  const { search } = useLocation()
  return <Navigate to={`${to}${search}`} replace />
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
          <Route path="oportunidades" element={<OpportunitiesListPage />} />
          <Route path="oportunidades/nova" element={<OpportunityFormPage />} />
          <Route path="oportunidades/:id" element={<OpportunityDetailPage />} />
          <Route path="oportunidades/:id/editar" element={<OpportunityFormPage />} />
          <Route path="estoque" element={<InventoryListPage />} />
          <Route path="estoque/novo" element={<InventoryNewPage />} />
          <Route path="estoque/:id" element={<InventoryDetailPage />} />
          <Route path="movimentacoes" element={<MovementsPage />} />
          <Route path="compras" element={<Navigate to="/movimentacoes?tipo=compras" replace />} />
          <Route path="compras/nova" element={<PurchaseFormPage />} />
          <Route path="compras/:id" element={<PurchaseDetailPage />} />
          <Route path="compras/:id/editar" element={<PurchaseFormPage />} />
          <Route path="vendas" element={<Navigate to="/movimentacoes?tipo=vendas" replace />} />
          <Route path="vendas/nova" element={<SaleFormPage />} />
          <Route path="vendas/:id" element={<SaleDetailPage />} />
          <Route path="vendas/:id/editar" element={<SaleFormPage />} />
          <Route path="dinheiro" element={<FinancePage />} />
          {/* Endereços antigos (favoritos, links salvos) continuam funcionando. */}
          <Route path="financeiro" element={<RedirectKeepingQuery to="/dinheiro" />} />
          <Route path="despesas" element={<Navigate to="/dinheiro?aba=despesas" replace />} />
          <Route path="contatos" element={<ModuleGate module="contacts" label="Contatos"><ContactsPage /></ModuleGate>} />
          <Route path="contatos/:id" element={<ModuleGate module="contacts" label="Contatos"><ContactDetailPage /></ModuleGate>} />
          <Route path="configuracoes" element={<SettingsPage />} />
          <Route path="mais" element={<MorePage />} />
          <Route path="admin" element={<AdminPage />} />
          {/* Já logado: entrar/cadastro levam ao início. */}
          <Route path="entrar" element={<Navigate to="/" replace />} />
          <Route path="cadastro" element={<Navigate to="/" replace />} />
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
  return (
    <BrowserRouter>
      {/* Link de "esqueci a senha": a troca de senha vem antes de qualquer rota. */}
      {session && recovering ? <ResetPasswordPage onDone={finishRecovery} /> : (
      <Routes>
        {/* Termos e privacidade são públicos: abrem com ou sem login. */}
        <Route path="termos" element={<TermsPage />} />
        <Route path="privacidade" element={<PrivacyPage />} />
        {session ? (
          <Route path="*" element={<Authenticated key={session.user.id} />} />
        ) : (
          <>
            {/* Visitante: página de venda no início; entrar e cadastro com endereço próprio (anúncios). */}
            <Route index element={<LandingPage />} />
            <Route path="cadastro" element={<LoginPage initialMode="signup" key="signup" />} />
            <Route path="*" element={<LoginPage key="signin" />} />
          </>
        )}
      </Routes>
      )}
    </BrowserRouter>
  )
}
