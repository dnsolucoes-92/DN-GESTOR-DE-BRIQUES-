-- =============================================================================
-- Organizador de Briques — Acréscimo de custo na mercadoria
--
-- "Paguei R$ 150 na bicicleta e gastei R$ 50 para deixá-la vendável: o custo
-- dela é R$ 200." O gasto de preparação (conserto, peça, limpeza, frete) entra
-- no CUSTO da mercadoria, não nas despesas do negócio: só pesa no resultado
-- quando a mercadoria é vendida (custo da mercadoria vendida).
--
-- Regras:
--   * O acréscimo é rateado entre as unidades em estoque no momento
--     (extra_unit_cost += valor / saldo). Para peça única (o caso comum), é
--     exatamente o valor informado.
--   * Só mercadoria com saldo recebe acréscimo (o custo de uma peça já vendida
--     está congelado na venda); para esse caso, use Despesas.
--   * Registros são imutáveis; erro se corrige com estorno, permitido enquanto
--     o saldo da mercadoria não mudou desde o acréscimo (senão o rateio já foi
--     parar em vendas/ajustes).
--   * Na venda, o custo unitário congelado passa a ser custo + acréscimos
--     (arredondado a centavos).
-- =============================================================================

alter table public.inventory_items
  add column extra_unit_cost numeric(14, 4) not null default 0 check (extra_unit_cost >= 0);

comment on column public.inventory_items.extra_unit_cost is
  'Acréscimos de custo por unidade em estoque (preparação, conserto). Escrito só por RPC.';

create table public.inventory_cost_additions (
  id                 uuid primary key default gen_random_uuid(),
  business_id        uuid not null references public.businesses (id) on delete cascade,
  inventory_item_id  uuid not null,
  amount             numeric(14, 2) not null check (amount > 0 and amount <= 100000000),
  description        text not null check (char_length(btrim(description)) between 1 and 200),
  occurred_on        date not null default current_date,
  units_at_addition  int not null check (units_at_addition > 0),
  client_ref         uuid,
  created_by         uuid not null,
  created_at         timestamptz not null default now(),
  reversed_at        timestamptz,
  reversed_by        uuid,
  reversal_reason    text check (reversal_reason is null or char_length(reversal_reason) <= 500),
  unique (business_id, client_ref),
  foreign key (inventory_item_id, business_id) references public.inventory_items (id, business_id),
  check ((reversed_at is null) = (reversed_by is null))
);
create index inventory_cost_additions_item_idx on public.inventory_cost_additions (inventory_item_id, created_at);
create index inventory_cost_additions_business_idx on public.inventory_cost_additions (business_id, occurred_on);

-- -----------------------------------------------------------------------------
-- Núcleo (privado): aplica um acréscimo num lote JÁ BLOQUEADO pelo chamador.
-- -----------------------------------------------------------------------------
create function private.apply_cost_addition(
  p_lot public.inventory_items,
  p_amount numeric,
  p_description text,
  p_occurred_on date,
  p_client_ref uuid,
  p_uid uuid
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_desc text := private.clean_text(p_description, 200);
  v_date date := coalesce(p_occurred_on, current_date);
  v_id   uuid;
begin
  if p_client_ref is not null then
    select id into v_id from public.inventory_cost_additions
     where business_id = p_lot.business_id and client_ref = p_client_ref;
    if found then
      return v_id; -- reenvio do mesmo pedido (idempotência)
    end if;
  end if;

  if p_lot.archived_at is not null then
    raise exception 'Esta mercadoria está arquivada.';
  end if;
  if p_lot.quantity_on_hand <= 0 then
    raise exception 'Esta mercadoria não tem saldo em estoque. Para gastos com peças já vendidas, registre uma despesa.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Informe um valor maior que zero.';
  end if;
  if p_amount <> round(p_amount, 2) then
    raise exception 'Use no máximo duas casas decimais no valor.';
  end if;
  if v_desc is null then
    raise exception 'Descreva o gasto (ex.: conserto, peça, limpeza).';
  end if;
  if v_date > current_date + 1 then
    raise exception 'A data do gasto não pode estar no futuro.';
  end if;

  insert into public.inventory_cost_additions
    (business_id, inventory_item_id, amount, description, occurred_on, units_at_addition, client_ref, created_by)
  values
    (p_lot.business_id, p_lot.id, p_amount, v_desc, v_date, p_lot.quantity_on_hand, p_client_ref, p_uid)
  returning id into v_id;

  update public.inventory_items
     set extra_unit_cost = extra_unit_cost + p_amount / p_lot.quantity_on_hand
   where id = p_lot.id;

  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPCs públicas
-- -----------------------------------------------------------------------------
create function public.inventory_cost_add(
  p_inventory_item_id uuid,
  p_amount numeric,
  p_description text,
  p_occurred_on date default null,
  p_client_ref uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business uuid;
  v_uid      uuid;
  v_lot      public.inventory_items%rowtype;
begin
  select business_id into v_business from public.inventory_items where id = p_inventory_item_id;
  v_uid := private.assert_role(v_business, 'operator');
  select * into v_lot from public.inventory_items where id = p_inventory_item_id for no key update;
  return private.apply_cost_addition(v_lot, p_amount, p_description, p_occurred_on, p_client_ref, v_uid);
end;
$$;

create function public.inventory_cost_reverse(p_addition_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_add      public.inventory_cost_additions%rowtype;
  v_lot      public.inventory_items%rowtype;
  v_uid      uuid;
begin
  select * into v_add from public.inventory_cost_additions where id = p_addition_id;
  v_uid := private.assert_role(v_add.business_id, 'operator');

  -- Ordem de bloqueio: lote, depois acréscimo (a mesma de inventory_cost_add).
  select * into v_lot from public.inventory_items where id = v_add.inventory_item_id for no key update;
  select * into v_add from public.inventory_cost_additions where id = p_addition_id for update;

  if v_add.reversed_at is not null then
    raise exception 'Este acréscimo já foi estornado.';
  end if;
  if v_lot.quantity_on_hand <> v_add.units_at_addition then
    raise exception 'O estoque desta mercadoria mudou depois do acréscimo (venda ou ajuste); ele já faz parte do custo do que saiu e não pode ser estornado.';
  end if;

  update public.inventory_cost_additions
     set reversed_at = now(), reversed_by = v_uid, reversal_reason = private.clean_text(p_reason, 500)
   where id = p_addition_id;

  update public.inventory_items
     set extra_unit_cost = greatest(0, extra_unit_cost - v_add.amount / v_add.units_at_addition)
   where id = v_lot.id;
end;
$$;

-- Cadastro de mercadoria com gastos já feitos, numa transação só (usado pelo
-- cadastro rápido e pelo cadastro por voz).
-- p_data: o mesmo de inventory_item_create + cost_additions: [{ amount, description }]
create function public.inventory_item_register(p_business_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id    uuid;
  v_uid   uuid;
  v_lot   public.inventory_items%rowtype;
  v_cost  jsonb;
  v_costs jsonb := coalesce(p_data -> 'cost_additions', '[]'::jsonb);
begin
  v_uid := private.assert_role(p_business_id, 'operator');
  if jsonb_typeof(v_costs) <> 'array' or jsonb_array_length(v_costs) > 20 then
    raise exception 'Lista de gastos inválida (máximo 20).';
  end if;

  v_id := public.inventory_item_create(p_business_id, p_data - 'cost_additions');

  for v_cost in select * from jsonb_array_elements(v_costs)
  loop
    select * into v_lot from public.inventory_items where id = v_id for no key update;
    perform private.apply_cost_addition(
      v_lot, private.to_numeric(v_cost ->> 'amount'), v_cost ->> 'description',
      private.to_date(p_data ->> 'acquired_on'), null, v_uid);
  end loop;

  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Venda: o custo congelado passa a incluir os acréscimos.
-- (Igual à versão anterior, exceto o cálculo de unit_cost.)
-- -----------------------------------------------------------------------------
create or replace function private.confirm_sale(p_sale_id uuid, p_uid uuid, p_payment jsonb)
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
    select si.id as sale_item_id, si.quantity, i.id as lot_id, i.name,
           case when i.unit_cost is null and i.extra_unit_cost = 0 then null
                else round(coalesce(i.unit_cost, 0) + i.extra_unit_cost, 2) end as unit_cost,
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

-- -----------------------------------------------------------------------------
-- Visão do estoque com custo total
-- -----------------------------------------------------------------------------
drop view public.v_inventory;
create view public.v_inventory with (security_invoker = true) as
select i.*,
       cat.name as category_name,
       -- custo por unidade = aquisição + acréscimos (null se nada for conhecido)
       case when i.unit_cost is null and i.extra_unit_cost = 0 then null
            else round(coalesce(i.unit_cost, 0) + i.extra_unit_cost, 2) end as unit_total_cost,
       coalesce(ca.total, 0) as cost_additions_total,
       case when i.unit_cost is null and i.extra_unit_cost = 0 then null
            else round(i.quantity_on_hand * (coalesce(i.unit_cost, 0) + i.extra_unit_cost), 2) end as stock_value,
       i.quantity_on_hand * coalesce(i.listed_price, i.suggested_price) as potential_value,
       pu.id as purchase_id,
       c.name as supplier_name
from public.inventory_items i
left join public.categories cat on cat.id = i.category_id
left join public.purchase_items pi on pi.id = i.purchase_item_id
left join public.purchases pu on pu.id = pi.purchase_id
left join public.contacts c on c.id = pu.contact_id
left join lateral (
  select sum(a.amount) as total
  from public.inventory_cost_additions a
  where a.inventory_item_id = i.id and a.reversed_at is null
) ca on true;

-- -----------------------------------------------------------------------------
-- Painel: estoque a custo total + gastos de preparação no período (saída de caixa)
-- -----------------------------------------------------------------------------
create or replace function public.business_summary(p_business_id uuid, p_from date, p_to date)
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
  additions_p as (
    select coalesce(sum(a.amount), 0) as total
    from public.inventory_cost_additions a
    where a.business_id = p_business_id and a.reversed_at is null
      and a.occurred_on between p_from and p_to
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
    select coalesce(sum(round(i.quantity_on_hand * (coalesce(i.unit_cost, 0) + i.extra_unit_cost), 2)), 0) as value,
           coalesce(sum(i.quantity_on_hand * coalesce(i.listed_price, i.suggested_price)), 0) as potential,
           coalesce(sum(i.quantity_on_hand), 0) as units,
           count(*) as lots,
           count(*) filter (where i.unit_cost is null and i.extra_unit_cost = 0) as unknown_cost_lots,
           count(*) filter (where coalesce(i.listed_price, i.suggested_price) is null) as unpriced_lots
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
    'cost_additions_total', additions_p.total,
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
    'stock_unknown_cost_lots', stock.unknown_cost_lots,
    'stock_unpriced_lots', stock.unpriced_lots
  )
  from sales_p, cogs_p, pay_p, purchases_p, expenses_p, additions_p, open_balances, stock;
$$;

-- -----------------------------------------------------------------------------
-- RLS e privilégios
-- -----------------------------------------------------------------------------
alter table public.inventory_cost_additions enable row level security;
create policy inventory_cost_additions_select on public.inventory_cost_additions for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));

revoke all on public.inventory_cost_additions from anon, authenticated;
grant select on public.inventory_cost_additions to authenticated;

revoke all on public.v_inventory from anon, authenticated;
grant select on public.v_inventory to authenticated;

revoke all on function private.apply_cost_addition(public.inventory_items, numeric, text, date, uuid, uuid) from public, anon, authenticated;
revoke all on function public.inventory_cost_add(uuid, numeric, text, date, uuid) from public, anon;
revoke all on function public.inventory_cost_reverse(uuid, text) from public, anon;
revoke all on function public.inventory_item_register(uuid, jsonb) from public, anon;
grant execute on function public.inventory_cost_add(uuid, numeric, text, date, uuid) to authenticated;
grant execute on function public.inventory_cost_reverse(uuid, text) to authenticated;
grant execute on function public.inventory_item_register(uuid, jsonb) to authenticated;
