-- =============================================================================
-- Organizador de Briques — Fase 2/3: Operações e financeiro
-- Contatos, categorias, estoque em lotes, compras, vendas, movimentações,
-- pagamentos/recebimentos, estornos e despesas.
--
-- Regras centrais (Documento Mestre, seção 6):
--   * Venda não é recebimento; compra não é pagamento.
--   * Toda entrada/saída de estoque gera uma movimentação (append-only).
--   * Custos históricos ficam congelados nos itens vendidos.
--   * Cancelamentos preservam histórico e exigem tratamento financeiro.
--   * Operações que tocam estoque e financeiro são atômicas e bloqueiam os
--     registros envolvidos (FOR UPDATE, em ordem determinística).
-- =============================================================================

create type public.operation_status as enum ('draft', 'confirmed', 'cancelled');

create type public.stock_movement_type as enum (
  'purchase_in',          -- entrada por compra confirmada
  'manual_in',            -- entrada avulsa (estoque inicial, sem compra)
  'sale_out',             -- saída por venda confirmada
  'sale_cancel_in',       -- devolução ao estoque por cancelamento de venda
  'purchase_cancel_out',  -- saída por cancelamento de compra
  'adjustment_in',        -- ajuste manual positivo
  'adjustment_out'        -- ajuste manual negativo
);

-- -----------------------------------------------------------------------------
-- Contatos
-- -----------------------------------------------------------------------------
create table public.contacts (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  phone       text check (phone is null or char_length(phone) <= 40),
  notes       text check (notes is null or char_length(notes) <= 2000),
  archived_at timestamptz,
  created_by  uuid not null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, business_id)
);
create index contacts_business_idx on public.contacts (business_id, name);
create trigger contacts_touch before update on public.contacts
  for each row execute function private.touch_updated_at();

-- -----------------------------------------------------------------------------
-- Categorias
-- -----------------------------------------------------------------------------
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  created_at  timestamptz not null default now(),
  unique (id, business_id)
);
create unique index categories_name_uniq on public.categories (business_id, lower(btrim(name)));

-- -----------------------------------------------------------------------------
-- Compras
-- -----------------------------------------------------------------------------
create table public.purchases (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses (id) on delete cascade,
  contact_id    uuid,
  purchase_date date not null default current_date,
  status        public.operation_status not null default 'draft',
  total         numeric(14, 2) not null default 0 check (total >= 0),
  notes         text check (notes is null or char_length(notes) <= 2000),
  client_ref    uuid,
  confirmed_at  timestamptz,
  confirmed_by  uuid,
  cancelled_at  timestamptz,
  cancelled_by  uuid,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 500),
  created_by    uuid not null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, business_id),
  unique (business_id, client_ref),
  foreign key (contact_id, business_id) references public.contacts (id, business_id),
  check (status = 'draft' or confirmed_at is not null),
  check (status <> 'cancelled' or cancelled_at is not null)
);
create index purchases_business_date_idx on public.purchases (business_id, purchase_date desc);
create index purchases_contact_idx on public.purchases (contact_id) where contact_id is not null;
create trigger purchases_touch before update on public.purchases
  for each row execute function private.touch_updated_at();

create table public.purchase_items (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null,
  purchase_id     uuid not null,
  name            text not null check (char_length(btrim(name)) between 1 and 160),
  category_id     uuid,
  quantity        int not null check (quantity > 0),
  unit_cost       numeric(14, 2) not null check (unit_cost >= 0),
  total           numeric(14, 2) generated always as (quantity * unit_cost) stored,
  suggested_price numeric(14, 2) check (suggested_price is null or suggested_price >= 0),
  listed_price    numeric(14, 2) check (listed_price is null or listed_price >= 0),
  description     text check (description is null or char_length(description) <= 4000),
  position        int not null default 0,
  unique (id, business_id),
  foreign key (purchase_id, business_id) references public.purchases (id, business_id) on delete cascade,
  foreign key (category_id, business_id) references public.categories (id, business_id)
);
create index purchase_items_purchase_idx on public.purchase_items (purchase_id);

-- -----------------------------------------------------------------------------
-- Estoque (lotes de aquisição)
-- Cada lote preserva seu custo histórico. quantity_on_hand só é alterado por
-- funções transacionais que também registram stock_movements.
-- -----------------------------------------------------------------------------
create table public.inventory_items (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses (id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 1 and 160),
  category_id      uuid,
  description      text check (description is null or char_length(description) <= 4000),
  unit_cost        numeric(14, 2) check (unit_cost is null or unit_cost >= 0),
  quantity_initial int not null check (quantity_initial > 0),
  quantity_on_hand int not null check (quantity_on_hand >= 0),
  suggested_price  numeric(14, 2) check (suggested_price is null or suggested_price >= 0),
  listed_price     numeric(14, 2) check (listed_price is null or listed_price >= 0),
  origin           text not null check (origin in ('purchase', 'manual')),
  purchase_item_id uuid unique,
  acquired_on      date not null default current_date,
  notes            text check (notes is null or char_length(notes) <= 2000),
  archived_at      timestamptz,
  created_by       uuid not null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, business_id),
  foreign key (category_id, business_id) references public.categories (id, business_id),
  foreign key (purchase_item_id, business_id) references public.purchase_items (id, business_id),
  check ((origin = 'purchase') = (purchase_item_id is not null))
);
create index inventory_items_business_idx on public.inventory_items (business_id, acquired_on desc);
create index inventory_items_available_idx on public.inventory_items (business_id)
  where quantity_on_hand > 0 and archived_at is null;

-- Proteções para atualizações diretas (via API) dos dados descritivos:
--   * custo só pode ser informado quando ainda não era conhecido;
--   * só arquiva lote sem saldo (evita alteração silenciosa de estoque).
create function private.inventory_items_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.unit_cost is distinct from old.unit_cost and old.unit_cost is not null then
    raise exception 'O custo de aquisição de um lote não pode ser alterado depois de informado.';
  end if;
  if new.archived_at is not null and old.archived_at is null and new.quantity_on_hand > 0 then
    raise exception 'Só é possível arquivar mercadorias sem saldo em estoque. Faça um ajuste de estoque antes.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger inventory_items_guard before update on public.inventory_items
  for each row execute function private.inventory_items_guard();

-- -----------------------------------------------------------------------------
-- Vendas
-- -----------------------------------------------------------------------------
create table public.sales (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null references public.businesses (id) on delete cascade,
  contact_id        uuid,
  sale_date         date not null default current_date,
  status            public.operation_status not null default 'draft',
  subtotal          numeric(14, 2) not null default 0 check (subtotal >= 0),
  discount          numeric(14, 2) not null default 0 check (discount >= 0),
  total             numeric(14, 2) generated always as (subtotal - discount) stored,
  notes             text check (notes is null or char_length(notes) <= 2000),
  client_ref        uuid,
  confirmed_at      timestamptz,
  confirmed_by      uuid,
  cancelled_at      timestamptz,
  cancelled_by      uuid,
  cancel_reason     text check (cancel_reason is null or char_length(cancel_reason) <= 500),
  returned_to_stock boolean,
  created_by        uuid not null default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, business_id),
  unique (business_id, client_ref),
  foreign key (contact_id, business_id) references public.contacts (id, business_id),
  check (discount <= subtotal),
  check (status = 'draft' or confirmed_at is not null),
  check (status <> 'cancelled' or cancelled_at is not null)
);
create index sales_business_date_idx on public.sales (business_id, sale_date desc);
create index sales_contact_idx on public.sales (contact_id) where contact_id is not null;
create trigger sales_touch before update on public.sales
  for each row execute function private.touch_updated_at();

create table public.sale_items (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null,
  sale_id           uuid not null,
  inventory_item_id uuid not null,
  description       text not null,
  quantity          int not null check (quantity > 0),
  unit_price        numeric(14, 2) not null check (unit_price >= 0),
  gross_total       numeric(14, 2) generated always as (quantity * unit_price) stored,
  discount_share    numeric(14, 2) not null default 0 check (discount_share >= 0),
  net_total         numeric(14, 2) generated always as (quantity * unit_price - discount_share) stored,
  -- Custo congelado no momento da confirmação (NULL = custo desconhecido).
  unit_cost         numeric(14, 2) check (unit_cost is null or unit_cost >= 0),
  cost_total        numeric(14, 2) generated always as (quantity * unit_cost) stored,
  position          int not null default 0,
  unique (id, business_id),
  unique (sale_id, inventory_item_id),
  foreign key (sale_id, business_id) references public.sales (id, business_id) on delete cascade,
  foreign key (inventory_item_id, business_id) references public.inventory_items (id, business_id),
  check (discount_share <= quantity * unit_price)
);
create index sale_items_sale_idx on public.sale_items (sale_id);
create index sale_items_item_idx on public.sale_items (inventory_item_id);

-- -----------------------------------------------------------------------------
-- Movimentações de estoque (append-only)
-- -----------------------------------------------------------------------------
create table public.stock_movements (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null,
  inventory_item_id uuid not null,
  movement_type     public.stock_movement_type not null,
  quantity          int not null check (quantity <> 0),
  purchase_item_id  uuid,
  sale_item_id      uuid,
  reason            text check (reason is null or char_length(reason) <= 500),
  occurred_on       date not null default current_date,
  created_by        uuid not null,
  created_at        timestamptz not null default now(),
  foreign key (inventory_item_id, business_id) references public.inventory_items (id, business_id),
  foreign key (purchase_item_id, business_id) references public.purchase_items (id, business_id),
  foreign key (sale_item_id, business_id) references public.sale_items (id, business_id),
  check (
    (movement_type in ('purchase_in', 'manual_in', 'sale_cancel_in', 'adjustment_in') and quantity > 0)
    or (movement_type in ('sale_out', 'purchase_cancel_out', 'adjustment_out') and quantity < 0)
  ),
  check ((movement_type in ('purchase_in', 'purchase_cancel_out')) = (purchase_item_id is not null)),
  check ((movement_type in ('sale_out', 'sale_cancel_in')) = (sale_item_id is not null)),
  check (movement_type not in ('adjustment_in', 'adjustment_out') or reason is not null)
);
-- Impede movimentações duplicadas para a mesma operação (ex.: cancelar 2x).
create unique index stock_movements_purchase_uniq on public.stock_movements (purchase_item_id, movement_type)
  where purchase_item_id is not null;
create unique index stock_movements_sale_uniq on public.stock_movements (sale_item_id, movement_type)
  where sale_item_id is not null;
create index stock_movements_item_idx on public.stock_movements (inventory_item_id, created_at);
create index stock_movements_business_idx on public.stock_movements (business_id, created_at desc);

create trigger stock_movements_immutable before update or delete on public.stock_movements
  for each row execute function private.prevent_modification();

-- -----------------------------------------------------------------------------
-- Pagamentos e recebimentos (append-only) e estornos
-- -----------------------------------------------------------------------------
create table public.operation_payments (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  sale_id     uuid,
  purchase_id uuid,
  amount      numeric(14, 2) not null check (amount > 0),
  paid_on     date not null default current_date,
  method      text check (method is null or method in
                ('cash', 'pix', 'credit_card', 'debit_card', 'bank_transfer', 'boleto', 'other')),
  notes       text check (notes is null or char_length(notes) <= 500),
  client_ref  uuid,
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  unique (id, business_id),
  unique (business_id, client_ref),
  foreign key (sale_id, business_id) references public.sales (id, business_id),
  foreign key (purchase_id, business_id) references public.purchases (id, business_id),
  check (num_nonnulls(sale_id, purchase_id) = 1)
);
create index operation_payments_sale_idx on public.operation_payments (sale_id) where sale_id is not null;
create index operation_payments_purchase_idx on public.operation_payments (purchase_id) where purchase_id is not null;
create index operation_payments_business_idx on public.operation_payments (business_id, paid_on desc);

create trigger operation_payments_immutable before update or delete on public.operation_payments
  for each row execute function private.prevent_modification();

create table public.payment_reversals (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  payment_id  uuid not null unique,
  reason      text check (reason is null or char_length(reason) <= 500),
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  foreign key (payment_id, business_id) references public.operation_payments (id, business_id)
);
create index payment_reversals_business_idx on public.payment_reversals (business_id);

create trigger payment_reversals_immutable before update or delete on public.payment_reversals
  for each row execute function private.prevent_modification();

-- -----------------------------------------------------------------------------
-- Despesas operacionais
-- -----------------------------------------------------------------------------
create table public.expenses (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses (id) on delete cascade,
  description   text not null check (char_length(btrim(description)) between 1 and 200),
  amount        numeric(14, 2) not null check (amount > 0 and amount = round(amount, 2)),
  expense_date  date not null default current_date,
  category      text not null default 'other' check (category in
                  ('transport', 'fuel', 'maintenance', 'packaging', 'advertising', 'other')),
  notes         text check (notes is null or char_length(notes) <= 2000),
  cancelled_at  timestamptz,
  cancelled_by  uuid,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 500),
  created_by    uuid not null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index expenses_business_date_idx on public.expenses (business_id, expense_date desc);
create trigger expenses_touch before update on public.expenses
  for each row execute function private.touch_updated_at();

-- =============================================================================
-- Funções internas
-- =============================================================================

-- Soma dos pagamentos/recebimentos ativos (não estornados) de uma operação.
create function private.active_paid(p_sale_id uuid, p_purchase_id uuid)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(p.amount), 0)
  from public.operation_payments p
  where (p.sale_id = p_sale_id or p.purchase_id = p_purchase_id)
    and not exists (select 1 from public.payment_reversals r where r.payment_id = p.id);
$$;

-- Registra um pagamento (compra) ou recebimento (venda), validando o saldo.
-- O chamador deve já ter verificado a permissão. A linha da operação é
-- bloqueada para serializar lançamentos concorrentes.
create function private.insert_payment(
  p_business_id uuid,
  p_sale_id uuid,
  p_purchase_id uuid,
  p_payment jsonb,
  p_uid uuid
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_amount  numeric;
  v_paid_on date;
  v_method  text;
  v_ref     uuid := private.to_uuid(p_payment ->> 'client_ref');
  v_status  public.operation_status;
  v_total   numeric;
  v_balance numeric;
  v_id      uuid;
begin
  if v_ref is not null then
    select id into v_id from public.operation_payments
     where business_id = p_business_id and client_ref = v_ref;
    if v_id is not null then
      return v_id; -- reenvio idempotente
    end if;
  end if;

  if p_sale_id is not null then
    select status, total into v_status, v_total from public.sales
     where id = p_sale_id and business_id = p_business_id for update;
  else
    select status, total into v_status, v_total from public.purchases
     where id = p_purchase_id and business_id = p_business_id for update;
  end if;

  if v_status is null then
    raise exception 'Operação não encontrada.';
  end if;
  if v_status <> 'confirmed' then
    raise exception 'Só é possível lançar valores em operações confirmadas.';
  end if;

  v_amount := private.money(private.to_numeric(p_payment ->> 'amount'), 'O valor', false);
  v_paid_on := coalesce(private.to_date(p_payment ->> 'paid_on'), current_date);
  v_method := nullif(p_payment ->> 'method', '');
  if v_method is not null and v_method not in
     ('cash', 'pix', 'credit_card', 'debit_card', 'bank_transfer', 'boleto', 'other') then
    raise exception 'Forma de pagamento inválida.';
  end if;

  v_balance := v_total - private.active_paid(p_sale_id, p_purchase_id);
  if v_amount > v_balance then
    raise exception 'O valor (R$ %) é maior que o saldo pendente (R$ %).',
      to_char(v_amount, 'FM999G999G990D00'), to_char(v_balance, 'FM999G999G990D00');
  end if;

  insert into public.operation_payments
    (business_id, sale_id, purchase_id, amount, paid_on, method, notes, client_ref, created_by)
  values
    (p_business_id, p_sale_id, p_purchase_id, v_amount, v_paid_on, v_method,
     private.clean_text(p_payment ->> 'notes', 500), v_ref, p_uid)
  returning id into v_id;

  return v_id;
end;
$$;

-- Estorna todos os lançamentos ativos de uma operação (usado em cancelamentos).
create function private.reverse_all_payments(p_business_id uuid, p_sale_id uuid, p_purchase_id uuid, p_reason text, p_uid uuid)
returns void
language sql
set search_path = ''
as $$
  insert into public.payment_reversals (business_id, payment_id, reason, created_by)
  select p.business_id, p.id, p_reason, p_uid
  from public.operation_payments p
  where p.business_id = p_business_id
    and (p.sale_id = p_sale_id or p.purchase_id = p_purchase_id)
    and not exists (select 1 from public.payment_reversals r where r.payment_id = p.id);
$$;

create function private.confirm_purchase(p_purchase_id uuid, p_uid uuid, p_payment jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_purchase public.purchases%rowtype;
  v_item     public.purchase_items%rowtype;
  v_lot_id   uuid;
begin
  select * into v_purchase from public.purchases where id = p_purchase_id for update;
  if v_purchase.status <> 'draft' then
    raise exception 'Esta compra já foi confirmada ou cancelada.';
  end if;
  if not exists (select 1 from public.purchase_items where purchase_id = p_purchase_id) then
    raise exception 'Adicione pelo menos um item à compra.';
  end if;

  update public.purchases
     set status = 'confirmed', confirmed_at = now(), confirmed_by = p_uid
   where id = p_purchase_id;

  for v_item in
    select * from public.purchase_items where purchase_id = p_purchase_id order by position, id
  loop
    insert into public.inventory_items
      (business_id, name, category_id, description, unit_cost, quantity_initial, quantity_on_hand,
       suggested_price, listed_price, origin, purchase_item_id, acquired_on, created_by)
    values
      (v_item.business_id, v_item.name, v_item.category_id, v_item.description, v_item.unit_cost,
       v_item.quantity, v_item.quantity, v_item.suggested_price, v_item.listed_price,
       'purchase', v_item.id, v_purchase.purchase_date, p_uid)
    returning id into v_lot_id;

    insert into public.stock_movements
      (business_id, inventory_item_id, movement_type, quantity, purchase_item_id, occurred_on, created_by)
    values
      (v_item.business_id, v_lot_id, 'purchase_in', v_item.quantity, v_item.id, v_purchase.purchase_date, p_uid);
  end loop;

  if p_payment is not null and coalesce(private.to_numeric(p_payment ->> 'amount'), 0) > 0 then
    perform private.insert_payment(
      v_purchase.business_id, null, p_purchase_id,
      p_payment || jsonb_build_object('paid_on', coalesce(p_payment ->> 'paid_on', v_purchase.purchase_date::text)),
      p_uid);
  end if;
end;
$$;

create function private.confirm_sale(p_sale_id uuid, p_uid uuid, p_payment jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_sale public.sales%rowtype;
  v_row  record;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if v_sale.status <> 'draft' then
    raise exception 'Esta venda já foi confirmada ou cancelada.';
  end if;
  if not exists (select 1 from public.sale_items where sale_id = p_sale_id) then
    raise exception 'Adicione pelo menos uma mercadoria à venda.';
  end if;

  -- Bloqueia os lotes em ordem determinística (evita deadlocks). Usa NO KEY
  -- UPDATE porque sale_items já segura KEY SHARE nos lotes via FK; FOR UPDATE
  -- causaria deadlock entre vendas concorrentes do mesmo lote.
  perform 1 from public.inventory_items
   where id in (select inventory_item_id from public.sale_items where sale_id = p_sale_id)
   order by id
   for no key update;

  for v_row in
    select si.id as sale_item_id, si.quantity, i.id as lot_id, i.name, i.unit_cost,
           i.quantity_on_hand, i.archived_at
    from public.sale_items si
    join public.inventory_items i on i.id = si.inventory_item_id
    where si.sale_id = p_sale_id
    order by i.id
  loop
    if v_row.archived_at is not null then
      raise exception '"%" não está mais disponível no estoque.', v_row.name;
    end if;
    if v_row.quantity_on_hand < v_row.quantity then
      raise exception 'Estoque insuficiente para "%": disponível %, solicitado %.',
        v_row.name, v_row.quantity_on_hand, v_row.quantity;
    end if;

    update public.sale_items
       set unit_cost = v_row.unit_cost, description = v_row.name
     where id = v_row.sale_item_id;

    update public.inventory_items
       set quantity_on_hand = quantity_on_hand - v_row.quantity
     where id = v_row.lot_id;

    insert into public.stock_movements
      (business_id, inventory_item_id, movement_type, quantity, sale_item_id, occurred_on, created_by)
    values
      (v_sale.business_id, v_row.lot_id, 'sale_out', -v_row.quantity, v_row.sale_item_id, v_sale.sale_date, p_uid);
  end loop;

  update public.sales
     set status = 'confirmed', confirmed_at = now(), confirmed_by = p_uid
   where id = p_sale_id;

  if p_payment is not null and coalesce(private.to_numeric(p_payment ->> 'amount'), 0) > 0 then
    perform private.insert_payment(
      v_sale.business_id, p_sale_id, null,
      p_payment || jsonb_build_object('paid_on', coalesce(p_payment ->> 'paid_on', v_sale.sale_date::text)),
      p_uid);
  end if;
end;
$$;

-- =============================================================================
-- RPCs públicas
-- =============================================================================

-- Entrada avulsa de mercadoria (estoque inicial / sem compra registrada).
-- Cadastro progressivo: só nome e quantidade são obrigatórios.
create function public.inventory_item_create(p_business_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.assert_role(p_business_id, 'operator');
  v_name     text := private.clean_text(p_data ->> 'name', 160);
  v_qty      int  := coalesce(private.to_int(p_data ->> 'quantity'), 1);
  v_cost     numeric := private.to_numeric(p_data ->> 'unit_cost');
  v_category uuid := private.to_uuid(p_data ->> 'category_id');
  v_date     date := coalesce(private.to_date(p_data ->> 'acquired_on'), current_date);
  v_id       uuid;
begin
  if v_name is null then
    raise exception 'Informe o nome da mercadoria.';
  end if;
  if v_qty <= 0 then
    raise exception 'A quantidade deve ser maior que zero.';
  end if;
  if v_cost is not null then
    v_cost := private.money(v_cost, 'O custo');
  end if;
  if v_category is not null and not exists
     (select 1 from public.categories where id = v_category and business_id = p_business_id) then
    raise exception 'Categoria não encontrada.';
  end if;

  insert into public.inventory_items
    (business_id, name, category_id, description, unit_cost, quantity_initial, quantity_on_hand,
     suggested_price, listed_price, origin, acquired_on, notes, created_by)
  values
    (p_business_id, v_name, v_category, private.clean_text(p_data ->> 'description', 4000), v_cost,
     v_qty, v_qty,
     case when private.to_numeric(p_data ->> 'suggested_price') is null then null
          else private.money(private.to_numeric(p_data ->> 'suggested_price'), 'O preço sugerido') end,
     case when private.to_numeric(p_data ->> 'listed_price') is null then null
          else private.money(private.to_numeric(p_data ->> 'listed_price'), 'O preço anunciado') end,
     'manual', v_date, private.clean_text(p_data ->> 'notes', 2000), v_uid)
  returning id into v_id;

  insert into public.stock_movements
    (business_id, inventory_item_id, movement_type, quantity, reason, occurred_on, created_by)
  values
    (p_business_id, v_id, 'manual_in', v_qty, 'Entrada avulsa', v_date, v_uid);

  return v_id;
end;
$$;

-- Ajuste manual de estoque, sempre com motivo.
create function public.stock_adjust(p_inventory_item_id uuid, p_quantity int, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business uuid;
  v_uid      uuid;
  v_lot      public.inventory_items%rowtype;
  v_reason   text := private.clean_text(p_reason, 500);
begin
  select business_id into v_business from public.inventory_items where id = p_inventory_item_id;
  v_uid := private.assert_role(v_business, 'operator');

  if p_quantity is null or p_quantity = 0 then
    raise exception 'Informe a quantidade a ajustar (positiva para entrada, negativa para saída).';
  end if;
  if v_reason is null then
    raise exception 'Informe o motivo do ajuste.';
  end if;

  select * into v_lot from public.inventory_items where id = p_inventory_item_id for no key update;
  if v_lot.archived_at is not null then
    raise exception 'Esta mercadoria está arquivada.';
  end if;
  if v_lot.quantity_on_hand + p_quantity < 0 then
    raise exception 'O ajuste deixaria o estoque negativo (saldo atual: %).', v_lot.quantity_on_hand;
  end if;

  update public.inventory_items
     set quantity_on_hand = quantity_on_hand + p_quantity
   where id = p_inventory_item_id;

  insert into public.stock_movements
    (business_id, inventory_item_id, movement_type, quantity, reason, created_by)
  values
    (v_business, p_inventory_item_id,
     case when p_quantity > 0 then 'adjustment_in'::public.stock_movement_type
          else 'adjustment_out'::public.stock_movement_type end,
     p_quantity, v_reason, v_uid);
end;
$$;

-- Cria (ou atualiza um rascunho de) compra e, opcionalmente, confirma.
-- p_data: { contact_id, purchase_date, notes, client_ref,
--           items: [{ name, quantity, unit_cost, category_id, suggested_price, listed_price, description }],
--           payment: { amount, paid_on, method, notes } }
create function public.purchase_save(
  p_business_id uuid,
  p_data jsonb,
  p_purchase_id uuid default null,
  p_confirm boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.assert_role(p_business_id, 'operator');
  v_contact  uuid := private.to_uuid(p_data ->> 'contact_id');
  v_date     date := coalesce(private.to_date(p_data ->> 'purchase_date'), current_date);
  v_ref      uuid := private.to_uuid(p_data ->> 'client_ref');
  v_id       uuid;
  v_item     jsonb;
  v_pos      int := 0;
  v_name     text;
  v_qty      int;
  v_cost     numeric;
  v_category uuid;
begin
  if jsonb_typeof(p_data -> 'items') is distinct from 'array' or jsonb_array_length(p_data -> 'items') = 0 then
    raise exception 'Adicione pelo menos um item à compra.';
  end if;
  if jsonb_array_length(p_data -> 'items') > 200 then
    raise exception 'Uma compra pode ter no máximo 200 itens.';
  end if;
  if v_contact is not null and not exists
     (select 1 from public.contacts where id = v_contact and business_id = p_business_id) then
    raise exception 'Contato não encontrado.';
  end if;

  if p_purchase_id is null then
    if v_ref is not null then
      select id into v_id from public.purchases where business_id = p_business_id and client_ref = v_ref;
      if v_id is not null then
        return v_id; -- reenvio idempotente
      end if;
    end if;
    insert into public.purchases (business_id, contact_id, purchase_date, notes, client_ref, created_by)
    values (p_business_id, v_contact, v_date, private.clean_text(p_data ->> 'notes', 2000), v_ref, v_uid)
    returning id into v_id;
  else
    select id into v_id from public.purchases
     where id = p_purchase_id and business_id = p_business_id and status = 'draft'
     for update;
    if v_id is null then
      raise exception 'Compra não encontrada ou já confirmada.';
    end if;
    update public.purchases
       set contact_id = v_contact, purchase_date = v_date,
           notes = private.clean_text(p_data ->> 'notes', 2000)
     where id = v_id;
    delete from public.purchase_items where purchase_id = v_id;
  end if;

  for v_item in select * from jsonb_array_elements(p_data -> 'items')
  loop
    v_pos := v_pos + 1;
    v_name := private.clean_text(v_item ->> 'name', 160);
    v_qty := private.to_int(v_item ->> 'quantity');
    v_cost := private.to_numeric(v_item ->> 'unit_cost');
    v_category := private.to_uuid(v_item ->> 'category_id');

    if v_name is null then
      raise exception 'Informe o nome do item %.', v_pos;
    end if;
    if v_qty is null or v_qty <= 0 then
      raise exception 'A quantidade de "%" deve ser maior que zero.', v_name;
    end if;
    if v_cost is null then
      raise exception 'Informe quanto foi pago por unidade de "%" (pode ser zero).', v_name;
    end if;
    v_cost := private.money(v_cost, format('O custo de "%s"', v_name));
    if v_category is not null and not exists
       (select 1 from public.categories where id = v_category and business_id = p_business_id) then
      raise exception 'Categoria não encontrada.';
    end if;

    insert into public.purchase_items
      (business_id, purchase_id, name, category_id, quantity, unit_cost, suggested_price, listed_price,
       description, position)
    values
      (p_business_id, v_id, v_name, v_category, v_qty, v_cost,
       case when private.to_numeric(v_item ->> 'suggested_price') is null then null
            else private.money(private.to_numeric(v_item ->> 'suggested_price'), 'O preço sugerido') end,
       case when private.to_numeric(v_item ->> 'listed_price') is null then null
            else private.money(private.to_numeric(v_item ->> 'listed_price'), 'O preço anunciado') end,
       private.clean_text(v_item ->> 'description', 4000), v_pos);
  end loop;

  update public.purchases
     set total = (select coalesce(sum(total), 0) from public.purchase_items where purchase_id = v_id)
   where id = v_id;

  if p_confirm then
    perform private.confirm_purchase(v_id, v_uid, p_data -> 'payment');
  end if;

  return v_id;
end;
$$;

create function public.purchase_confirm(p_purchase_id uuid, p_payment jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business uuid;
  v_uid      uuid;
begin
  select business_id into v_business from public.purchases where id = p_purchase_id;
  v_uid := private.assert_role(v_business, 'operator');
  perform private.confirm_purchase(p_purchase_id, v_uid, p_payment);
end;
$$;

-- Rascunhos não fazem parte do histórico e podem ser descartados.
create function public.purchase_discard_draft(p_purchase_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business uuid;
begin
  select business_id into v_business from public.purchases where id = p_purchase_id;
  perform private.assert_role(v_business, 'operator');
  delete from public.purchases where id = p_purchase_id and status = 'draft';
  if not found then
    raise exception 'Somente rascunhos podem ser descartados.';
  end if;
end;
$$;

-- Cancela uma compra confirmada. Só é permitido se todas as unidades
-- compradas ainda estão no estoque. Exige tratar os pagamentos existentes.
create function public.purchase_cancel(
  p_purchase_id uuid,
  p_reason text default null,
  p_reverse_payments boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business uuid;
  v_uid      uuid;
  v_purchase public.purchases%rowtype;
  v_lot      record;
  v_paid     numeric;
  v_reason   text := private.clean_text(p_reason, 500);
begin
  select business_id into v_business from public.purchases where id = p_purchase_id;
  v_uid := private.assert_role(v_business, 'operator');

  select * into v_purchase from public.purchases where id = p_purchase_id for update;
  if v_purchase.status <> 'confirmed' then
    raise exception 'Somente compras confirmadas podem ser canceladas.';
  end if;

  v_paid := private.active_paid(null, p_purchase_id);
  if v_paid > 0 and not p_reverse_payments then
    raise exception 'Esta compra tem R$ % em pagamentos registrados. Confirme o estorno dos pagamentos para cancelar.',
      to_char(v_paid, 'FM999G999G990D00');
  end if;

  for v_lot in
    select i.id, i.name, i.quantity_on_hand, pi.quantity, pi.id as purchase_item_id
    from public.inventory_items i
    join public.purchase_items pi on pi.id = i.purchase_item_id
    where pi.purchase_id = p_purchase_id
    order by i.id
    for no key update of i
  loop
    if v_lot.quantity_on_hand <> v_lot.quantity then
      raise exception 'Não é possível cancelar: parte de "%" já saiu do estoque (vendida ou ajustada). Cancele as vendas relacionadas ou ajuste o estoque antes.',
        v_lot.name;
    end if;

    update public.inventory_items
       set quantity_on_hand = 0, archived_at = now()
     where id = v_lot.id;

    insert into public.stock_movements
      (business_id, inventory_item_id, movement_type, quantity, purchase_item_id, reason, created_by)
    values
      (v_business, v_lot.id, 'purchase_cancel_out', -v_lot.quantity, v_lot.purchase_item_id,
       coalesce(v_reason, 'Cancelamento da compra'), v_uid);
  end loop;

  if v_paid > 0 then
    perform private.reverse_all_payments(v_business, null, p_purchase_id,
      coalesce(v_reason, 'Cancelamento da compra'), v_uid);
  end if;

  update public.purchases
     set status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid, cancel_reason = v_reason
   where id = p_purchase_id;
end;
$$;

-- Cria (ou atualiza um rascunho de) venda e, opcionalmente, confirma.
-- p_data: { contact_id, sale_date, notes, discount, client_ref,
--           items: [{ inventory_item_id, quantity, unit_price }],
--           payment: { amount, paid_on, method, notes } }
create function public.sale_save(
  p_business_id uuid,
  p_data jsonb,
  p_sale_id uuid default null,
  p_confirm boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.assert_role(p_business_id, 'operator');
  v_contact  uuid := private.to_uuid(p_data ->> 'contact_id');
  v_date     date := coalesce(private.to_date(p_data ->> 'sale_date'), current_date);
  v_ref      uuid := private.to_uuid(p_data ->> 'client_ref');
  v_discount numeric := coalesce(private.to_numeric(p_data ->> 'discount'), 0);
  v_subtotal numeric;
  v_id       uuid;
  v_item     jsonb;
  v_pos      int := 0;
  v_lot_id   uuid;
  v_lot_name text;
  v_qty      int;
  v_price    numeric;
begin
  if jsonb_typeof(p_data -> 'items') is distinct from 'array' or jsonb_array_length(p_data -> 'items') = 0 then
    raise exception 'Adicione pelo menos uma mercadoria à venda.';
  end if;
  if jsonb_array_length(p_data -> 'items') > 200 then
    raise exception 'Uma venda pode ter no máximo 200 itens.';
  end if;
  if v_contact is not null and not exists
     (select 1 from public.contacts where id = v_contact and business_id = p_business_id) then
    raise exception 'Contato não encontrado.';
  end if;
  v_discount := private.money(v_discount, 'O desconto');

  if p_sale_id is null then
    if v_ref is not null then
      select id into v_id from public.sales where business_id = p_business_id and client_ref = v_ref;
      if v_id is not null then
        return v_id; -- reenvio idempotente (evita venda duplicada)
      end if;
    end if;
    insert into public.sales (business_id, contact_id, sale_date, notes, client_ref, created_by)
    values (p_business_id, v_contact, v_date, private.clean_text(p_data ->> 'notes', 2000), v_ref, v_uid)
    returning id into v_id;
  else
    select id into v_id from public.sales
     where id = p_sale_id and business_id = p_business_id and status = 'draft'
     for update;
    if v_id is null then
      raise exception 'Venda não encontrada ou já confirmada.';
    end if;
    update public.sales
       set contact_id = v_contact, sale_date = v_date, notes = private.clean_text(p_data ->> 'notes', 2000),
           discount = 0, subtotal = 0
     where id = v_id;
    delete from public.sale_items where sale_id = v_id;
  end if;

  for v_item in select * from jsonb_array_elements(p_data -> 'items')
  loop
    v_pos := v_pos + 1;
    v_lot_id := private.to_uuid(v_item ->> 'inventory_item_id');
    v_qty := private.to_int(v_item ->> 'quantity');
    v_price := private.to_numeric(v_item ->> 'unit_price');

    select name into v_lot_name from public.inventory_items
     where id = v_lot_id and business_id = p_business_id;
    if v_lot_name is null then
      raise exception 'Mercadoria % não encontrada no estoque.', v_pos;
    end if;
    if v_qty is null or v_qty <= 0 then
      raise exception 'A quantidade de "%" deve ser maior que zero.', v_lot_name;
    end if;
    if v_price is null then
      raise exception 'Informe o preço de "%".', v_lot_name;
    end if;
    v_price := private.money(v_price, format('O preço de "%s"', v_lot_name));

    if exists (select 1 from public.sale_items where sale_id = v_id and inventory_item_id = v_lot_id) then
      raise exception '"%" foi adicionada mais de uma vez. Ajuste a quantidade em uma única linha.', v_lot_name;
    end if;

    insert into public.sale_items
      (business_id, sale_id, inventory_item_id, description, quantity, unit_price, position)
    values
      (p_business_id, v_id, v_lot_id, v_lot_name, v_qty, v_price, v_pos);
  end loop;

  select coalesce(sum(gross_total), 0) into v_subtotal from public.sale_items where sale_id = v_id;
  if v_discount > v_subtotal then
    raise exception 'O desconto não pode ser maior que o valor dos itens.';
  end if;

  update public.sales set subtotal = v_subtotal, discount = v_discount where id = v_id;

  -- Rateio proporcional do desconto entre os itens (regra 6.6). A diferença
  -- de arredondamento fica no item de maior valor, garantindo soma exata.
  if v_discount > 0 then
    with base as (
      select si.id, si.gross_total,
             row_number() over (order by si.gross_total desc, si.id) as rn
      from public.sale_items si
      where si.sale_id = v_id
    ), shares as (
      select id, rn, round(v_discount * gross_total / v_subtotal, 2) as share from base
    )
    update public.sale_items si
       set discount_share = s.share
         + case when s.rn = 1 then v_discount - (select sum(share) from shares) else 0 end
      from shares s
     where si.id = s.id;
  end if;

  if p_confirm then
    perform private.confirm_sale(v_id, v_uid, p_data -> 'payment');
  end if;

  return v_id;
end;
$$;

create function public.sale_confirm(p_sale_id uuid, p_payment jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business uuid;
  v_uid      uuid;
begin
  select business_id into v_business from public.sales where id = p_sale_id;
  v_uid := private.assert_role(v_business, 'operator');
  perform private.confirm_sale(p_sale_id, v_uid, p_payment);
end;
$$;

create function public.sale_discard_draft(p_sale_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business uuid;
begin
  select business_id into v_business from public.sales where id = p_sale_id;
  perform private.assert_role(v_business, 'operator');
  delete from public.sales where id = p_sale_id and status = 'draft';
  if not found then
    raise exception 'Somente rascunhos podem ser descartados.';
  end if;
end;
$$;

-- Cancela uma venda confirmada. Por padrão devolve as mercadorias ao estoque.
-- Exige tratar os recebimentos existentes (estorno explícito).
create function public.sale_cancel(
  p_sale_id uuid,
  p_reason text default null,
  p_return_to_stock boolean default true,
  p_reverse_payments boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business uuid;
  v_uid      uuid;
  v_sale     public.sales%rowtype;
  v_row      record;
  v_paid     numeric;
  v_reason   text := private.clean_text(p_reason, 500);
begin
  select business_id into v_business from public.sales where id = p_sale_id;
  v_uid := private.assert_role(v_business, 'operator');

  select * into v_sale from public.sales where id = p_sale_id for update;
  if v_sale.status <> 'confirmed' then
    raise exception 'Somente vendas confirmadas podem ser canceladas.';
  end if;

  v_paid := private.active_paid(p_sale_id, null);
  if v_paid > 0 and not p_reverse_payments then
    raise exception 'Esta venda tem R$ % em recebimentos registrados. Confirme o estorno dos recebimentos para cancelar.',
      to_char(v_paid, 'FM999G999G990D00');
  end if;

  if coalesce(p_return_to_stock, true) then
    perform 1 from public.inventory_items
     where id in (select inventory_item_id from public.sale_items where sale_id = p_sale_id)
     order by id
     for no key update;

    for v_row in
      select si.id, si.quantity, si.inventory_item_id
      from public.sale_items si
      where si.sale_id = p_sale_id
      order by si.inventory_item_id
    loop
      update public.inventory_items
         set quantity_on_hand = quantity_on_hand + v_row.quantity
       where id = v_row.inventory_item_id;

      insert into public.stock_movements
        (business_id, inventory_item_id, movement_type, quantity, sale_item_id, reason, created_by)
      values
        (v_business, v_row.inventory_item_id, 'sale_cancel_in', v_row.quantity, v_row.id,
         coalesce(v_reason, 'Cancelamento da venda'), v_uid);
    end loop;
  end if;

  if v_paid > 0 then
    perform private.reverse_all_payments(v_business, p_sale_id, null,
      coalesce(v_reason, 'Cancelamento da venda'), v_uid);
  end if;

  update public.sales
     set status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid, cancel_reason = v_reason,
         returned_to_stock = coalesce(p_return_to_stock, true)
   where id = p_sale_id;
end;
$$;

-- Registra recebimento (venda) ou pagamento (compra).
create function public.payment_register(
  p_sale_id uuid default null,
  p_purchase_id uuid default null,
  p_payment jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business uuid;
  v_uid      uuid;
begin
  if num_nonnulls(p_sale_id, p_purchase_id) <> 1 then
    raise exception 'Informe a venda ou a compra.';
  end if;
  if p_sale_id is not null then
    select business_id into v_business from public.sales where id = p_sale_id;
  else
    select business_id into v_business from public.purchases where id = p_purchase_id;
  end if;
  v_uid := private.assert_role(v_business, 'operator');
  return private.insert_payment(v_business, p_sale_id, p_purchase_id, coalesce(p_payment, '{}'::jsonb), v_uid);
end;
$$;

-- Estorna um lançamento financeiro (o original é preservado).
create function public.payment_reverse(p_payment_id uuid, p_reason text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.operation_payments%rowtype;
  v_uid     uuid;
  v_id      uuid;
begin
  select * into v_payment from public.operation_payments where id = p_payment_id;
  v_uid := private.assert_role(v_payment.business_id, 'operator');

  -- Serializa com outros lançamentos da mesma operação.
  if v_payment.sale_id is not null then
    perform 1 from public.sales where id = v_payment.sale_id for update;
  else
    perform 1 from public.purchases where id = v_payment.purchase_id for update;
  end if;

  if exists (select 1 from public.payment_reversals where payment_id = p_payment_id) then
    raise exception 'Este lançamento já foi estornado.';
  end if;

  insert into public.payment_reversals (business_id, payment_id, reason, created_by)
  values (v_payment.business_id, p_payment_id, private.clean_text(p_reason, 500), v_uid)
  returning id into v_id;

  return v_id;
end;
$$;

create function public.expense_cancel(p_expense_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business uuid;
  v_uid      uuid;
begin
  select business_id into v_business from public.expenses where id = p_expense_id;
  v_uid := private.assert_role(v_business, 'operator');
  update public.expenses
     set cancelled_at = now(), cancelled_by = v_uid, cancel_reason = private.clean_text(p_reason, 500)
   where id = p_expense_id and cancelled_at is null;
  if not found then
    raise exception 'Esta despesa já foi cancelada.';
  end if;
end;
$$;

-- =============================================================================
-- Views de consulta (security_invoker: respeitam o RLS do usuário)
-- =============================================================================
create view public.v_payments with (security_invoker = true) as
select p.*,
       case when p.sale_id is not null then 'in' else 'out' end as direction,
       r.id is not null as reversed,
       r.created_at as reversed_at,
       r.reason as reversal_reason
from public.operation_payments p
left join public.payment_reversals r on r.payment_id = p.id;

create view public.v_sales with (security_invoker = true) as
select s.*,
       c.name as contact_name,
       coalesce(pay.paid, 0) as paid,
       case when s.status = 'confirmed' then s.total - coalesce(pay.paid, 0) else 0 end as balance,
       (select count(*) from public.sale_items si where si.sale_id = s.id) as item_count,
       (select string_agg(si.description, ', ' order by si.position)
          from public.sale_items si where si.sale_id = s.id) as items_summary
from public.sales s
left join public.contacts c on c.id = s.contact_id
left join lateral (
  select sum(p.amount) as paid
  from public.operation_payments p
  where p.sale_id = s.id
    and not exists (select 1 from public.payment_reversals r where r.payment_id = p.id)
) pay on true;

create view public.v_purchases with (security_invoker = true) as
select pu.*,
       c.name as contact_name,
       coalesce(pay.paid, 0) as paid,
       case when pu.status = 'confirmed' then pu.total - coalesce(pay.paid, 0) else 0 end as balance,
       (select count(*) from public.purchase_items pi where pi.purchase_id = pu.id) as item_count,
       (select string_agg(pi.name, ', ' order by pi.position)
          from public.purchase_items pi where pi.purchase_id = pu.id) as items_summary
from public.purchases pu
left join public.contacts c on c.id = pu.contact_id
left join lateral (
  select sum(p.amount) as paid
  from public.operation_payments p
  where p.purchase_id = pu.id
    and not exists (select 1 from public.payment_reversals r where r.payment_id = p.id)
) pay on true;

create view public.v_inventory with (security_invoker = true) as
select i.*,
       cat.name as category_name,
       i.quantity_on_hand * i.unit_cost as stock_value,
       i.quantity_on_hand * coalesce(i.listed_price, i.suggested_price) as potential_value,
       pu.id as purchase_id,
       c.name as supplier_name
from public.inventory_items i
left join public.categories cat on cat.id = i.category_id
left join public.purchase_items pi on pi.id = i.purchase_item_id
left join public.purchases pu on pu.id = pi.purchase_id
left join public.contacts c on c.id = pu.contact_id;

-- =============================================================================
-- Resumo do negócio (painel). SECURITY INVOKER: só enxerga dados permitidos.
-- Critérios:
--   * Vendas, CMV e despesas: competência (data da operação) no período.
--   * Recebido/pago: data do lançamento no período, desconsiderando estornados.
--   * A receber / a pagar / estoque: posição atual (independe do período).
--   * Resultado operacional estimado = receita líquida - CMV - despesas.
-- =============================================================================
create function public.business_summary(p_business_id uuid, p_from date, p_to date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with
  sales_p as (
    select coalesce(sum(s.total), 0) as total, coalesce(sum(s.discount), 0) as discount, count(*) as cnt
    from public.sales s
    where s.business_id = p_business_id and s.status = 'confirmed'
      and s.sale_date between p_from and p_to
  ),
  cogs_p as (
    select coalesce(sum(si.cost_total), 0) as cogs,
           count(*) filter (where si.unit_cost is null) as unknown_cost_items
    from public.sale_items si
    join public.sales s on s.id = si.sale_id
    where s.business_id = p_business_id and s.status = 'confirmed'
      and s.sale_date between p_from and p_to
  ),
  pay_p as (
    select coalesce(sum(p.amount) filter (where p.sale_id is not null), 0) as received,
           coalesce(sum(p.amount) filter (where p.purchase_id is not null), 0) as paid
    from public.operation_payments p
    where p.business_id = p_business_id and p.paid_on between p_from and p_to
      and not exists (select 1 from public.payment_reversals r where r.payment_id = p.id)
  ),
  purchases_p as (
    select coalesce(sum(pu.total), 0) as total, count(*) as cnt
    from public.purchases pu
    where pu.business_id = p_business_id and pu.status = 'confirmed'
      and pu.purchase_date between p_from and p_to
  ),
  expenses_p as (
    select coalesce(sum(e.amount), 0) as total
    from public.expenses e
    where e.business_id = p_business_id and e.cancelled_at is null
      and e.expense_date between p_from and p_to
  ),
  open_balances as (
    select
      (select coalesce(sum(balance), 0) from public.v_sales
        where business_id = p_business_id and status = 'confirmed') as receivable,
      (select count(*) from public.v_sales
        where business_id = p_business_id and status = 'confirmed' and balance > 0) as receivable_count,
      (select coalesce(sum(balance), 0) from public.v_purchases
        where business_id = p_business_id and status = 'confirmed') as payable,
      (select count(*) from public.v_purchases
        where business_id = p_business_id and status = 'confirmed' and balance > 0) as payable_count
  ),
  stock as (
    select coalesce(sum(i.quantity_on_hand * i.unit_cost), 0) as value,
           coalesce(sum(i.quantity_on_hand * coalesce(i.listed_price, i.suggested_price)), 0) as potential,
           coalesce(sum(i.quantity_on_hand), 0) as units,
           count(*) as lots,
           count(*) filter (where i.unit_cost is null) as unknown_cost_lots
    from public.inventory_items i
    where i.business_id = p_business_id and i.archived_at is null and i.quantity_on_hand > 0
  )
  select jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'sales_total', sales_p.total,
    'sales_discount', sales_p.discount,
    'sales_count', sales_p.cnt,
    'cogs', cogs_p.cogs,
    'unknown_cost_items', cogs_p.unknown_cost_items,
    'gross_margin', sales_p.total - cogs_p.cogs,
    'received', pay_p.received,
    'paid', pay_p.paid,
    'purchases_total', purchases_p.total,
    'purchases_count', purchases_p.cnt,
    'expenses_total', expenses_p.total,
    'operating_result', sales_p.total - cogs_p.cogs - expenses_p.total,
    'receivable', open_balances.receivable,
    'receivable_count', open_balances.receivable_count,
    'payable', open_balances.payable,
    'payable_count', open_balances.payable_count,
    'stock_value', stock.value,
    'stock_potential', stock.potential,
    'stock_units', stock.units,
    'stock_lots', stock.lots,
    'stock_unknown_cost_lots', stock.unknown_cost_lots
  )
  from sales_p, cogs_p, pay_p, purchases_p, expenses_p, open_balances, stock;
$$;

-- =============================================================================
-- RLS
-- =============================================================================
alter table public.contacts enable row level security;
alter table public.categories enable row level security;
alter table public.inventory_items enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_items enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.stock_movements enable row level security;
alter table public.operation_payments enable row level security;
alter table public.payment_reversals enable row level security;
alter table public.expenses enable row level security;

-- Leitura: qualquer membro do negócio.
create policy contacts_select on public.contacts for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));
create policy categories_select on public.categories for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));
create policy inventory_items_select on public.inventory_items for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));
create policy purchases_select on public.purchases for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));
create policy purchase_items_select on public.purchase_items for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));
create policy sales_select on public.sales for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));
create policy sale_items_select on public.sale_items for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));
create policy stock_movements_select on public.stock_movements for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));
create policy operation_payments_select on public.operation_payments for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));
create policy payment_reversals_select on public.payment_reversals for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));
create policy expenses_select on public.expenses for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));

-- Escrita direta (somente cadastros simples): operadores ou acima.
-- Operações de estoque/financeiro só acontecem pelas RPCs acima.
create policy contacts_insert on public.contacts for insert to authenticated
  with check (business_id in (select private.member_business_ids('operator')));
create policy contacts_update on public.contacts for update to authenticated
  using (business_id in (select private.member_business_ids('operator')))
  with check (business_id in (select private.member_business_ids('operator')));

create policy categories_insert on public.categories for insert to authenticated
  with check (business_id in (select private.member_business_ids('operator')));
create policy categories_update on public.categories for update to authenticated
  using (business_id in (select private.member_business_ids('operator')))
  with check (business_id in (select private.member_business_ids('operator')));

create policy inventory_items_update on public.inventory_items for update to authenticated
  using (business_id in (select private.member_business_ids('operator')))
  with check (business_id in (select private.member_business_ids('operator')));

create policy expenses_insert on public.expenses for insert to authenticated
  with check (business_id in (select private.member_business_ids('operator')));
create policy expenses_update on public.expenses for update to authenticated
  using (business_id in (select private.member_business_ids('operator')))
  with check (business_id in (select private.member_business_ids('operator')));
