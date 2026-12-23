export type Role = 'owner' | 'admin' | 'operator' | 'viewer'
export type OperationStatus = 'draft' | 'confirmed' | 'cancelled'
export type Decimal = string

export interface Business {
  id: string; name: string; created_at: string
  segment: string | null
  module_expenses: boolean
  module_contacts: boolean
}
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled'
export interface Subscription {
  business_id: string; status: SubscriptionStatus; trial_ends_at: string; paid_until: string | null
  asaas_subscription_id: string | null; updated_at: string
}
export interface Membership { business_id: string; role: Role; businesses: Business }
export interface Member { user_id: string; email: string; role: Role; created_at: string }

export interface Contact {
  id: string; business_id: string; name: string; phone: string | null; notes: string | null
  archived_at: string | null; created_at: string
}
export interface Category { id: string; business_id: string; name: string }

export interface InventoryItem {
  id: string; business_id: string; name: string; category_id: string | null; category_name: string | null
  description: string | null; unit_cost: Decimal | null; quantity_initial: number; quantity_on_hand: number
  suggested_price: Decimal | null; listed_price: Decimal | null; origin: 'purchase' | 'manual'
  acquired_on: string; notes: string | null; archived_at: string | null; created_at: string
  stock_value: Decimal | null; potential_value: Decimal | null; purchase_id: string | null; supplier_name: string | null
  /** Acréscimos de custo por unidade (preparação/conserto), já incluídos em unit_total_cost. */
  extra_unit_cost: Decimal
  /** Custo por unidade = aquisição + acréscimos; null se nada for conhecido. */
  unit_total_cost: Decimal | null
  /** Soma dos acréscimos de custo não estornados. */
  cost_additions_total: Decimal
  /** Menor preço aceitável na venda (definido pela pessoa). */
  min_price: Decimal | null
  /** Oportunidade de origem, se a mercadoria veio de uma. */
  opportunity_id: string | null
}

export type OpportunityStatus = 'watching' | 'negotiating' | 'acquired' | 'discarded'
export interface Opportunity {
  id: string; business_id: string; name: string; category_id: string | null; status: OpportunityStatus
  asking_price: Decimal | null; target_price: Decimal | null; expected_costs: Decimal
  expected_sale_price: Decimal | null; listing_url: string | null; notes: string | null
  inventory_item_id: string | null; acquired_at: string | null; discarded_at: string | null
  discard_reason: string | null; created_at: string; updated_at: string
}
export interface OpportunityOffer {
  id: string; opportunity_id: string; side: 'mine' | 'theirs'; amount: Decimal; note: string | null
  created_by: string; created_at: string
}
export const OPPORTUNITY_LABELS: Record<OpportunityStatus, string> = {
  watching: 'Avaliando', negotiating: 'Negociando', acquired: 'Comprado', discarded: 'Descartado',
}

export interface PlanInfo { name: string; price: number; trial_days: number; grace_days: number }

export interface AdminOverview {
  generated_at: string
  users_total: number; users_last_30d: number; businesses_total: number
  subscriptions: { active: number; trialing: number; grace: number; past_due: number; canceled: number; with_provider: number }
  mrr_contracted: number; revenue_received_30d: number; revenue_received_total: number; refunds_total: number
  plan: PlanInfo
  recent_events: { id: string; event: string; result: string | null; received_at: string }[]
  failed_events: { id: string; event: string; result: string | null; received_at: string }[]
  audit: { action: string; reason: string | null; created_at: string }[]
}

export interface CostAddition {
  id: string; inventory_item_id: string; amount: Decimal; description: string; occurred_on: string
  units_at_addition: number; created_by: string; created_at: string
  reversed_at: string | null; reversed_by: string | null; reversal_reason: string | null
}

export interface StockMovement {
  id: string; inventory_item_id: string; movement_type: string; quantity: number
  reason: string | null; occurred_on: string; created_at: string; created_by: string
  purchase_item_id: string | null; sale_item_id: string | null
}

interface OperationBase {
  id: string; business_id: string; contact_id: string | null; contact_name: string | null
  status: OperationStatus; total: Decimal; paid: Decimal; balance: Decimal; notes: string | null
  item_count: number; items_summary: string | null
  confirmed_at: string | null; cancelled_at: string | null; cancel_reason: string | null; created_at: string
}
export interface Purchase extends OperationBase { purchase_date: string }
export interface Sale extends OperationBase {
  sale_date: string; subtotal: Decimal; discount: Decimal; returned_to_stock: boolean | null
}

export interface PurchaseItem {
  id: string; name: string; quantity: number; unit_cost: Decimal; total: Decimal; position: number
}
export interface SaleItem {
  id: string; inventory_item_id: string; description: string; quantity: number; unit_price: Decimal
  gross_total: Decimal; discount_share: Decimal; net_total: Decimal; unit_cost: Decimal | null
  cost_total: Decimal | null; position: number
}

export type PaymentMethod = 'cash' | 'pix' | 'credit_card' | 'debit_card' | 'bank_transfer' | 'boleto' | 'other'
export interface Payment {
  id: string; sale_id: string | null; purchase_id: string | null; amount: Decimal; paid_on: string
  method: PaymentMethod | null; notes: string | null; created_at: string
  direction: 'in' | 'out'; reversed: boolean; reversed_at: string | null; reversal_reason: string | null
}

export type ExpenseCategory = 'transport' | 'fuel' | 'maintenance' | 'packaging' | 'advertising' | 'other'
export interface Expense {
  id: string; description: string; amount: Decimal; expense_date: string; category: ExpenseCategory
  notes: string | null; cancelled_at: string | null; cancel_reason: string | null; created_at: string
}

export interface Summary {
  sales_total: Decimal; sales_discount: Decimal; sales_count: number; cogs: Decimal; unknown_cost_items: number
  gross_margin: Decimal; received: Decimal; paid: Decimal; purchases_total: Decimal; purchases_count: number
  expenses_total: Decimal; operating_result: Decimal; receivable: Decimal; receivable_count: number
  payable: Decimal; payable_count: number; stock_value: Decimal; stock_potential: Decimal
  stock_units: number; stock_lots: number; stock_unknown_cost_lots: number
  stock_unpriced_lots: number; cost_additions_total: Decimal
}

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Proprietário', admin: 'Administrador', operator: 'Operador', viewer: 'Somente leitura',
}
export const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Dinheiro', pix: 'Pix', credit_card: 'Cartão de crédito', debit_card: 'Cartão de débito',
  bank_transfer: 'Transferência', boleto: 'Boleto', other: 'Outro',
}
export const EXPENSE_LABELS: Record<ExpenseCategory, string> = {
  transport: 'Transporte', fuel: 'Combustível', maintenance: 'Manutenção', packaging: 'Embalagens',
  advertising: 'Divulgação', other: 'Outras',
}
export const MOVEMENT_LABELS: Record<string, string> = {
  purchase_in: 'Entrada por compra', manual_in: 'Entrada avulsa', sale_out: 'Saída por venda',
  sale_cancel_in: 'Devolução (venda cancelada)', purchase_cancel_out: 'Saída (compra cancelada)',
  adjustment_in: 'Ajuste (entrada)', adjustment_out: 'Ajuste (saída)',
}
export const STATUS_LABELS: Record<OperationStatus, string> = {
  draft: 'Rascunho', confirmed: 'Confirmada', cancelled: 'Cancelada',
}

const RANK: Record<Role, number> = { owner: 4, admin: 3, operator: 2, viewer: 1 }
export function canAtLeast(role: Role | undefined, min: Role): boolean {
  return role ? RANK[role] >= RANK[min] : false
}
