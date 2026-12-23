import { supabase } from './supabase'
import type {
  AdminOverview, Business, Category, Contact, CostAddition, Expense, InventoryItem, Member, Membership, Opportunity,
  OpportunityOffer, OpportunityStatus, Payment, PlanInfo, Purchase, PurchaseItem, Role, Sale, SaleItem, StockMovement,
  Subscription, Summary,
} from './types'

/** Lança o erro do Supabase (exibido pela UI) em vez de devolver dados parciais. */
function unwrap<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error
  return res.data as T
}

const LIST_LIMIT = 500

// ---------- Assinatura ----------
export async function getSubscription(businessId: string): Promise<Subscription | null> {
  return unwrap(await supabase.from('business_subscriptions')
    .select('business_id, status, trial_ends_at, paid_until, asaas_subscription_id, updated_at')
    .eq('business_id', businessId).maybeSingle()) as Subscription | null
}

export interface CheckoutResult { invoiceUrl: string | null; dueDate: string | null; subscriptionId: string }

/** Cria/reaproveita a assinatura no Asaas (Edge Function; a chave do Asaas fica só no servidor). */
export async function startCheckout(input: { businessId: string; cpfCnpj?: string; name?: string }): Promise<CheckoutResult> {
  return invokeBilling({ action: 'checkout', ...input }) as Promise<CheckoutResult>
}
export async function cancelSubscription(businessId: string): Promise<void> {
  await invokeBilling({ action: 'cancel', businessId })
}
async function invokeBilling(body: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabase.functions.invoke('billing', { body })
  if (error) {
    // FunctionsHttpError traz a resposta; a função devolve { error: mensagem em português }.
    const ctx = (error as { context?: unknown }).context
    if (ctx instanceof Response) {
      const body = await ctx.json().catch(() => null) as { error?: string } | null
      if (body?.error) throw new Error(body.error)
    }
    throw error
  }
  return data
}

// ---------- Negócios e membros ----------
export async function listMemberships(userId: string): Promise<Membership[]> {
  return unwrap(await supabase.from('business_members')
    .select('business_id, role, businesses(id, name, created_at, segment, module_expenses, module_contacts)')
    .eq('user_id', userId)) as unknown as Membership[]
}
export interface BusinessSetup {
  name: string
  segment?: string | null
  categories?: string[]
  moduleExpenses?: boolean
  moduleContacts?: boolean
}
/** Cria o negócio já com a estrutura inicial (categorias e módulos), numa única transação. */
export async function createBusiness(setup: BusinessSetup): Promise<string> {
  return unwrap(await supabase.rpc('create_business', {
    p_name: setup.name,
    p_segment: setup.segment ?? null,
    p_categories: setup.categories ?? [],
    p_module_expenses: setup.moduleExpenses ?? false,
    p_module_contacts: setup.moduleContacts ?? false,
  })) as string
}
export async function updateBusiness(id: string, data: Partial<Pick<Business, 'name' | 'segment' | 'module_expenses' | 'module_contacts'>>) {
  unwrap(await supabase.from('businesses').update(data).eq('id', id))
}
export async function listMembers(businessId: string): Promise<Member[]> {
  return unwrap(await supabase.rpc('list_business_members', { p_business_id: businessId })) as Member[]
}
export async function addMember(businessId: string, email: string, role: Role) {
  unwrap(await supabase.rpc('add_business_member', { p_business_id: businessId, p_email: email, p_role: role }))
}
export async function updateMemberRole(businessId: string, userId: string, role: Role) {
  unwrap(await supabase.rpc('update_business_member_role', { p_business_id: businessId, p_user_id: userId, p_role: role }))
}
export async function removeMember(businessId: string, userId: string) {
  unwrap(await supabase.rpc('remove_business_member', { p_business_id: businessId, p_user_id: userId }))
}

// ---------- Painel ----------
export async function getSummary(businessId: string, from: string, to: string): Promise<Summary> {
  return unwrap(await supabase.rpc('business_summary', { p_business_id: businessId, p_from: from, p_to: to })) as Summary
}

// ---------- Contatos e categorias ----------
export async function listContacts(businessId: string): Promise<Contact[]> {
  return unwrap(await supabase.from('contacts').select('*').eq('business_id', businessId)
    .is('archived_at', null).order('name').limit(LIST_LIMIT)) as Contact[]
}
export async function getContact(id: string): Promise<Contact> {
  return unwrap(await supabase.from('contacts').select('*').eq('id', id).single()) as Contact
}
export async function createContact(businessId: string, data: { name: string; phone?: string | null; notes?: string | null }): Promise<Contact> {
  return unwrap(await supabase.from('contacts').insert({ business_id: businessId, ...data }).select().single()) as Contact
}
export async function updateContact(id: string, data: Partial<Pick<Contact, 'name' | 'phone' | 'notes' | 'archived_at'>>) {
  unwrap(await supabase.from('contacts').update(data).eq('id', id))
}
export async function listCategories(businessId: string): Promise<Category[]> {
  return unwrap(await supabase.from('categories').select('*').eq('business_id', businessId).order('name')) as Category[]
}
export async function createCategory(businessId: string, name: string): Promise<Category> {
  return unwrap(await supabase.from('categories').insert({ business_id: businessId, name }).select().single()) as Category
}
export async function renameCategory(id: string, name: string) {
  unwrap(await supabase.from('categories').update({ name }).eq('id', id))
}
/** Só exclui categoria sem uso: o banco recusa (FK) se houver mercadoria ou compra ligada. */
export async function deleteCategory(id: string) {
  unwrap(await supabase.from('categories').delete().eq('id', id))
}

// ---------- Estoque ----------
export async function listInventory(businessId: string, opts: { onlyAvailable?: boolean } = {}): Promise<InventoryItem[]> {
  let q = supabase.from('v_inventory').select('*').eq('business_id', businessId).is('archived_at', null)
  if (opts.onlyAvailable) q = q.gt('quantity_on_hand', 0)
  return unwrap(await q.order('acquired_on', { ascending: false }).order('created_at', { ascending: false }).limit(LIST_LIMIT)) as InventoryItem[]
}
export async function getInventoryItem(id: string): Promise<InventoryItem> {
  return unwrap(await supabase.from('v_inventory').select('*').eq('id', id).single()) as InventoryItem
}
export async function listMovements(itemId: string): Promise<StockMovement[]> {
  return unwrap(await supabase.from('stock_movements').select('*').eq('inventory_item_id', itemId)
    .order('created_at', { ascending: false })) as StockMovement[]
}
export async function createInventoryItem(businessId: string, data: Record<string, unknown>): Promise<string> {
  return unwrap(await supabase.rpc('inventory_item_create', { p_business_id: businessId, p_data: data })) as string
}
export async function updateInventoryItem(id: string, data: Record<string, unknown>) {
  unwrap(await supabase.from('inventory_items').update(data).eq('id', id))
}
/** Cadastra a mercadoria e seus acréscimos de custo numa única transação. */
export async function registerInventoryItem(businessId: string, data: Record<string, unknown>): Promise<string> {
  return unwrap(await supabase.rpc('inventory_item_register', { p_business_id: businessId, p_data: data })) as string
}
export async function listCostAdditions(itemId: string): Promise<CostAddition[]> {
  return unwrap(await supabase.from('inventory_cost_additions')
    .select('id, inventory_item_id, amount, description, occurred_on, units_at_addition, created_by, created_at, reversed_at, reversed_by, reversal_reason')
    .eq('inventory_item_id', itemId).order('created_at', { ascending: false })) as CostAddition[]
}
/** clientRef torna o envio idempotente (duplo clique / nova tentativa não duplica o gasto). */
/** Gastos de preparação no período (saída de caixa), com o nome da mercadoria. */
export async function listCostAdditionsInPeriod(businessId: string, from: string, to: string): Promise<(CostAddition & { item_name: string | null })[]> {
  const rows = unwrap(await supabase.from('inventory_cost_additions')
    .select('id, inventory_item_id, amount, description, occurred_on, units_at_addition, created_by, created_at, reversed_at, reversed_by, reversal_reason, item:inventory_items(name)')
    .eq('business_id', businessId).gte('occurred_on', from).lte('occurred_on', to)
    .order('occurred_on', { ascending: false }).limit(LIST_LIMIT)) as unknown as (CostAddition & { item: { name: string } | null })[]
  return rows.map(({ item, ...a }) => ({ ...a, item_name: item?.name ?? null }))
}
export async function addCost(input: { itemId: string; amount: string; description: string; occurredOn: string; clientRef: string }) {
  return unwrap(await supabase.rpc('inventory_cost_add', {
    p_inventory_item_id: input.itemId, p_amount: input.amount, p_description: input.description,
    p_occurred_on: input.occurredOn, p_client_ref: input.clientRef,
  })) as string
}
export async function reverseCost(additionId: string, reason: string | null) {
  unwrap(await supabase.rpc('inventory_cost_reverse', { p_addition_id: additionId, p_reason: reason }))
}
export async function adjustStock(itemId: string, quantity: number, reason: string) {
  unwrap(await supabase.rpc('stock_adjust', { p_inventory_item_id: itemId, p_quantity: quantity, p_reason: reason }))
}

// ---------- Atividade recente (Início) ----------
export interface Activity {
  id: string; kind: 'sale' | 'purchase'; date: string; created_at: string; total: string; balance: string
  status: Sale['status']; contact_name: string | null; items_summary: string | null
}
/** Últimas compras e vendas (rascunhos de fora), mais recentes primeiro. */
export async function listRecentActivity(businessId: string, limit = 6): Promise<Activity[]> {
  const cols = 'id, created_at, total, balance, status, contact_name, items_summary'
  const [sales, purchases] = await Promise.all([
    supabase.from('v_sales').select(`${cols}, sale_date`).eq('business_id', businessId).neq('status', 'draft')
      .order('created_at', { ascending: false }).limit(limit),
    supabase.from('v_purchases').select(`${cols}, purchase_date`).eq('business_id', businessId).neq('status', 'draft')
      .order('created_at', { ascending: false }).limit(limit),
  ])
  const s = (unwrap(sales) as unknown as (Sale & { sale_date: string })[]).map((r) => ({ ...pick(r), kind: 'sale' as const, date: r.sale_date }))
  const p = (unwrap(purchases) as unknown as (Purchase & { purchase_date: string })[]).map((r) => ({ ...pick(r), kind: 'purchase' as const, date: r.purchase_date }))
  return [...s, ...p].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit)
}
function pick(r: Sale | Purchase) {
  return { id: r.id, created_at: r.created_at, total: r.total, balance: r.balance, status: r.status, contact_name: r.contact_name, items_summary: r.items_summary }
}

// ---------- Compras ----------
export async function listPurchases(businessId: string, opts: { openOnly?: boolean; contactId?: string } = {}): Promise<Purchase[]> {
  let q = supabase.from('v_purchases').select('*').eq('business_id', businessId)
  if (opts.openOnly) q = q.eq('status', 'confirmed').gt('balance', 0)
  if (opts.contactId) q = q.eq('contact_id', opts.contactId)
  return unwrap(await q.order('purchase_date', { ascending: false }).order('created_at', { ascending: false }).limit(LIST_LIMIT)) as Purchase[]
}
export async function getPurchase(id: string) {
  const [purchase, items, payments] = await Promise.all([
    supabase.from('v_purchases').select('*').eq('id', id).single(),
    supabase.from('purchase_items').select('*').eq('purchase_id', id).order('position'),
    supabase.from('v_payments').select('*').eq('purchase_id', id).order('created_at'),
  ])
  return { purchase: unwrap(purchase) as Purchase, items: unwrap(items) as PurchaseItem[], payments: unwrap(payments) as Payment[] }
}
export async function savePurchase(businessId: string, data: Record<string, unknown>, confirm: boolean, purchaseId?: string): Promise<string> {
  return unwrap(await supabase.rpc('purchase_save', {
    p_business_id: businessId, p_data: data, p_confirm: confirm, p_purchase_id: purchaseId ?? null,
  })) as string
}
export async function confirmPurchase(id: string) {
  unwrap(await supabase.rpc('purchase_confirm', { p_purchase_id: id, p_payment: null }))
}
export async function discardPurchaseDraft(id: string) {
  unwrap(await supabase.rpc('purchase_discard_draft', { p_purchase_id: id }))
}
export async function cancelPurchase(id: string, reason: string, reversePayments: boolean) {
  unwrap(await supabase.rpc('purchase_cancel', { p_purchase_id: id, p_reason: reason || null, p_reverse_payments: reversePayments }))
}

// ---------- Vendas ----------
export async function listSales(businessId: string, opts: { openOnly?: boolean; contactId?: string } = {}): Promise<Sale[]> {
  let q = supabase.from('v_sales').select('*').eq('business_id', businessId)
  if (opts.openOnly) q = q.eq('status', 'confirmed').gt('balance', 0)
  if (opts.contactId) q = q.eq('contact_id', opts.contactId)
  return unwrap(await q.order('sale_date', { ascending: false }).order('created_at', { ascending: false }).limit(LIST_LIMIT)) as Sale[]
}
export async function getSale(id: string) {
  const [sale, items, payments] = await Promise.all([
    supabase.from('v_sales').select('*').eq('id', id).single(),
    supabase.from('sale_items').select('*').eq('sale_id', id).order('position'),
    supabase.from('v_payments').select('*').eq('sale_id', id).order('created_at'),
  ])
  return { sale: unwrap(sale) as Sale, items: unwrap(items) as SaleItem[], payments: unwrap(payments) as Payment[] }
}
export async function saveSale(businessId: string, data: Record<string, unknown>, confirm: boolean, saleId?: string): Promise<string> {
  return unwrap(await supabase.rpc('sale_save', {
    p_business_id: businessId, p_data: data, p_confirm: confirm, p_sale_id: saleId ?? null,
  })) as string
}
export async function confirmSale(id: string) {
  unwrap(await supabase.rpc('sale_confirm', { p_sale_id: id, p_payment: null }))
}
export async function discardSaleDraft(id: string) {
  unwrap(await supabase.rpc('sale_discard_draft', { p_sale_id: id }))
}
export async function cancelSale(id: string, reason: string, returnToStock: boolean, reversePayments: boolean) {
  unwrap(await supabase.rpc('sale_cancel', {
    p_sale_id: id, p_reason: reason || null, p_return_to_stock: returnToStock, p_reverse_payments: reversePayments,
  }))
}

// ---------- Financeiro ----------
export async function registerPayment(target: { saleId?: string; purchaseId?: string }, payment: Record<string, unknown>) {
  return unwrap(await supabase.rpc('payment_register', {
    p_sale_id: target.saleId ?? null, p_purchase_id: target.purchaseId ?? null, p_payment: payment,
  })) as string
}
export async function reversePayment(paymentId: string, reason: string) {
  unwrap(await supabase.rpc('payment_reverse', { p_payment_id: paymentId, p_reason: reason || null }))
}
export async function listPayments(businessId: string, from: string, to: string): Promise<Payment[]> {
  return unwrap(await supabase.from('v_payments').select('*').eq('business_id', businessId)
    .gte('paid_on', from).lte('paid_on', to).order('paid_on', { ascending: false }).order('created_at', { ascending: false })
    .limit(LIST_LIMIT)) as Payment[]
}

// ---------- Despesas ----------
export async function listExpenses(businessId: string, from: string, to: string): Promise<Expense[]> {
  return unwrap(await supabase.from('expenses').select('*').eq('business_id', businessId)
    .gte('expense_date', from).lte('expense_date', to)
    .order('expense_date', { ascending: false }).order('created_at', { ascending: false }).limit(LIST_LIMIT)) as Expense[]
}
export async function createExpense(businessId: string, data: Record<string, unknown>) {
  unwrap(await supabase.from('expenses').insert({ business_id: businessId, ...data }))
}
export async function cancelExpense(id: string, reason: string) {
  unwrap(await supabase.rpc('expense_cancel', { p_expense_id: id, p_reason: reason || null }))
}

// ---------- Oportunidades ----------
export async function listOpportunities(businessId: string, statuses: OpportunityStatus[]): Promise<Opportunity[]> {
  return unwrap(await supabase.from('opportunities').select('*').eq('business_id', businessId).in('status', statuses)
    .order('updated_at', { ascending: false }).limit(LIST_LIMIT)) as Opportunity[]
}
export async function getOpportunity(id: string) {
  const [opp, offers] = await Promise.all([
    supabase.from('opportunities').select('*').eq('id', id).single(),
    supabase.from('opportunity_offers').select('*').eq('opportunity_id', id).order('created_at'),
  ])
  return { opportunity: unwrap(opp) as Opportunity, offers: unwrap(offers) as OpportunityOffer[] }
}
/** clientRef torna a criação idempotente (duplo clique não duplica). */
export async function saveOpportunity(businessId: string, data: Record<string, unknown>, opts: { id?: string; clientRef?: string } = {}): Promise<string> {
  return unwrap(await supabase.rpc('opportunity_save', {
    p_business_id: businessId, p_data: data, p_id: opts.id ?? null, p_client_ref: opts.clientRef ?? null,
  })) as string
}
export async function addOpportunityOffer(id: string, side: 'mine' | 'theirs', amount: string, note: string | null) {
  return unwrap(await supabase.rpc('opportunity_add_offer', { p_opportunity_id: id, p_side: side, p_amount: amount, p_note: note })) as string
}
export async function discardOpportunity(id: string, reason: string | null) {
  unwrap(await supabase.rpc('opportunity_discard', { p_opportunity_id: id, p_reason: reason }))
}
export async function reopenOpportunity(id: string) {
  unwrap(await supabase.rpc('opportunity_reopen', { p_opportunity_id: id }))
}
/** Comprei: vira mercadoria (idempotente: repetir devolve a mesma). */
export async function convertOpportunity(id: string, data: Record<string, unknown>): Promise<string> {
  return unwrap(await supabase.rpc('opportunity_convert', { p_opportunity_id: id, p_data: data })) as string
}

// ---------- Plano e administração da plataforma ----------
export async function getPlanInfo(): Promise<PlanInfo> {
  const p = unwrap(await supabase.rpc('plan_info')) as PlanInfo
  return { ...p, price: Number(p.price) }
}
export async function isPlatformAdmin(): Promise<boolean> {
  return unwrap(await supabase.rpc('is_platform_admin')) as boolean
}
export async function getAdminOverview(): Promise<AdminOverview> {
  return unwrap(await supabase.rpc('admin_overview')) as AdminOverview
}
export async function updatePlan(price: string, trialDays: number, graceDays: number, reason: string): Promise<PlanInfo> {
  return unwrap(await supabase.rpc('admin_update_plan', {
    p_price: price, p_trial_days: trialDays, p_grace_days: graceDays, p_reason: reason,
  })) as PlanInfo
}
