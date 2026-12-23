-- =============================================================================
-- BOM NEGÓCIO — Integridade financeira e cobrança (auditoria de 23/12/2026)
--
-- 1. Versão de estoque (stock_version). O estorno de um acréscimo de custo só
--    era bloqueado se o SALDO tivesse mudado. Mas o saldo pode voltar ao mesmo
--    valor depois de várias movimentações (vende 1, cancela a venda), e o
--    rateio já teria ido parar no custo congelado de uma venda. Agora todo
--    movimento de saldo incrementa stock_version, e o estorno exige a mesma
--    versão do momento do acréscimo.
--
-- 2. Cobrança com razão por cobrança (billing_payments). Antes, um estorno
--    recuava paid_until para o vencimento da cobrança estornada, mesmo que um
--    período POSTERIOR já estivesse pago (evento antigo invalidava período
--    novo). Agora cada cobrança cobre seu próprio intervalo; paid_until é o
--    maior "coberto até" entre as cobranças pagas e não estornadas. Estorno é
--    terminal: um "recebido" que chega depois do estorno (fora de ordem) não
--    reativa a cobrança. Valor abaixo do plano não concede acesso.
--
-- 3. Parâmetros comerciais centralizados (billing_config), lidos pelo banco e
--    pelas Edge Functions, em vez de espalhados no código.
--
-- 4. Trava de checkout: impede que dois cliques simultâneos criem duas
--    assinaturas (duas cobranças) no Asaas.
--
-- Migration aditiva: não apaga dados.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Versão de estoque
-- -----------------------------------------------------------------------------
alter table public.inventory_items
  add column stock_version bigint not null default 0;
alter table public.inventory_cost_additions
  add column stock_version_at_addition bigint;

comment on column public.inventory_items.stock_version is
  'Incrementada a cada mudança de saldo (mantida por trigger; não é gravável pelo cliente).';

-- Dados existentes: versão = número de movimentações do lote; acréscimo = número
-- de movimentações do lote até o instante dele.
update public.inventory_items i
   set stock_version = (select count(*) from public.stock_movements m where m.inventory_item_id = i.id);
update public.inventory_cost_additions a
   set stock_version_at_addition = (
     select count(*) from public.stock_movements m
      where m.inventory_item_id = a.inventory_item_id and m.created_at <= a.created_at);
alter table public.inventory_cost_additions
  alter column stock_version_at_addition set not null;

create or replace function private.inventory_items_guard()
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
  -- A versão só muda aqui, e só quando o saldo muda (ninguém a grava diretamente).
  new.stock_version := old.stock_version
    + case when new.quantity_on_hand is distinct from old.quantity_on_hand then 1 else 0 end;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.apply_cost_addition(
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
    (business_id, inventory_item_id, amount, description, occurred_on, units_at_addition,
     stock_version_at_addition, client_ref, created_by)
  values
    (p_lot.business_id, p_lot.id, p_amount, v_desc, v_date, p_lot.quantity_on_hand,
     p_lot.stock_version, p_client_ref, p_uid)
  returning id into v_id;

  update public.inventory_items
     set extra_unit_cost = extra_unit_cost + p_amount / p_lot.quantity_on_hand
   where id = p_lot.id;

  return v_id;
end;
$$;

create or replace function public.inventory_cost_reverse(p_addition_id uuid, p_reason text default null)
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
  if v_lot.stock_version <> v_add.stock_version_at_addition
     or v_lot.quantity_on_hand <> v_add.units_at_addition then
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

-- -----------------------------------------------------------------------------
-- 3. Parâmetros comerciais (uma linha só)
-- -----------------------------------------------------------------------------
create table public.billing_config (
  id            boolean primary key default true check (id),
  plan_name     text not null check (char_length(plan_name) between 1 and 120),
  plan_price    numeric(10, 2) not null check (plan_price > 0),
  trial_days    int not null check (trial_days between 0 and 90),
  grace_days    int not null check (grace_days between 0 and 30),
  updated_at    timestamptz not null default now()
);
insert into public.billing_config (plan_name, plan_price, trial_days, grace_days)
values ('BOM NEGÓCIO — assinatura mensal', 49.90, 14, 3);
create trigger billing_config_touch before update on public.billing_config
  for each row execute function private.touch_updated_at();

create or replace function private.billing_grace()
returns interval
language sql
stable
security definer
set search_path = ''
as $$ select make_interval(days => grace_days) from public.billing_config $$;

create function private.billing_trial_end()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$ select now() + make_interval(days => trial_days) from public.billing_config $$;

alter table public.business_subscriptions
  alter column trial_ends_at set default private.billing_trial_end();

-- Dados públicos do plano (página de venda e tela de assinatura).
create function public.plan_info()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('name', plan_name, 'price', plan_price, 'trial_days', trial_days, 'grace_days', grace_days)
  from public.billing_config
$$;

-- -----------------------------------------------------------------------------
-- 2. Razão de cobranças
-- -----------------------------------------------------------------------------
create table public.billing_payments (
  provider_payment_id  text primary key,
  business_id          uuid not null references public.businesses (id) on delete cascade,
  subscription_id      text,
  due_date             date,
  covers_until         timestamptz,
  value                numeric(12, 2),
  state                text not null check (state in ('paid', 'refunded', 'underpaid', 'legacy')),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (state not in ('paid', 'legacy') or covers_until is not null)
);
create index billing_payments_business_idx on public.billing_payments (business_id, covers_until desc);
create trigger billing_payments_touch before update on public.billing_payments
  for each row execute function private.touch_updated_at();

-- Períodos pagos antes desta migration (sem id de cobrança) viram uma linha "legacy".
insert into public.billing_payments (provider_payment_id, business_id, subscription_id, covers_until, state)
select 'legacy:' || business_id, business_id, asaas_subscription_id, paid_until, 'legacy'
from public.business_subscriptions
where paid_until is not null;

alter table public.billing_events
  add column result text,
  add column payment_id text;

alter table public.business_subscriptions
  add column checkout_lock_until timestamptz;

drop function public.billing_apply_event(text, text, text, date);

-- Aplica um evento do Asaas de forma idempotente e independente da ordem.
-- Retorna 'ok', 'duplicate', 'unknown_subscription', 'invalid', 'underpaid' ou 'ignored'.
create function public.billing_apply_event(
  p_event_id text,
  p_event text,
  p_subscription_id text,
  p_due_date date,
  p_payment_id text default null,
  p_value numeric default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business  uuid;
  v_price     numeric;
  v_pid       text;
  v_until     timestamptz;
  v_result    text := 'ok';
  v_existing  text;
begin
  if p_event_id is null or p_event is null then
    raise exception 'Evento inválido.';
  end if;

  select business_id into v_business from public.business_subscriptions
   where asaas_subscription_id = p_subscription_id
   for update;

  insert into public.billing_events (id, event, business_id, payment_id)
  values (p_event_id, p_event, v_business, p_payment_id)
  on conflict (id) do nothing;
  if not found then
    return 'duplicate';
  end if;

  if v_business is null then
    v_result := 'unknown_subscription';
  elsif p_event in ('PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED') then
    if p_due_date is null then
      -- Não lança: um erro faria o Asaas reenviar para sempre o mesmo evento irrecuperável.
      v_result := 'invalid';
    else
      select plan_price into v_price from public.billing_config;
      v_pid := coalesce(p_payment_id, 'due:' || p_subscription_id || ':' || p_due_date);
      v_until := (p_due_date + interval '1 month')::timestamp at time zone 'America/Sao_Paulo';
      select state into v_existing from public.billing_payments where provider_payment_id = v_pid for update;

      if v_existing = 'refunded' then
        v_result := 'ignored';  -- estorno é terminal (evento fora de ordem)
      elsif p_value is not null and p_value < v_price then
        insert into public.billing_payments (provider_payment_id, business_id, subscription_id, due_date, value, state)
        values (v_pid, v_business, p_subscription_id, p_due_date, p_value, 'underpaid')
        on conflict (provider_payment_id) do nothing;
        v_result := 'underpaid';
      else
        insert into public.billing_payments (provider_payment_id, business_id, subscription_id, due_date, covers_until, value, state)
        values (v_pid, v_business, p_subscription_id, p_due_date, v_until, p_value, 'paid')
        on conflict (provider_payment_id) do update
          set state = 'paid', covers_until = excluded.covers_until,
              value = coalesce(excluded.value, public.billing_payments.value)
          where public.billing_payments.state <> 'refunded';
        update public.business_subscriptions set status = 'active' where business_id = v_business;
      end if;
    end if;
  elsif p_event in ('PAYMENT_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE') then
    v_pid := coalesce(p_payment_id, 'due:' || p_subscription_id || ':' || coalesce(p_due_date::text, '?'));
    insert into public.billing_payments (provider_payment_id, business_id, subscription_id, due_date, value, state)
    values (v_pid, v_business, p_subscription_id, p_due_date, p_value, 'refunded')
    on conflict (provider_payment_id) do update set state = 'refunded';
  elsif p_event = 'PAYMENT_OVERDUE' then
    null; -- o status é recalculado abaixo
  elsif p_event in ('SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED') then
    update public.business_subscriptions set status = 'canceled' where business_id = v_business;
  else
    v_result := 'ignored';
  end if;

  if v_business is not null and v_result in ('ok', 'underpaid') then
    -- paid_until = maior cobertura entre cobranças pagas e não estornadas.
    update public.business_subscriptions s
       set paid_until = (select max(p.covers_until) from public.billing_payments p
                          where p.business_id = s.business_id and p.state in ('paid', 'legacy'))
     where s.business_id = v_business;
    update public.business_subscriptions s
       set status = 'past_due'
     where s.business_id = v_business
       and s.status in ('active', 'trialing')
       and s.trial_ends_at <= now()
       and (s.paid_until is null or s.paid_until + private.billing_grace() <= now());
  end if;

  update public.billing_events set result = v_result where id = p_event_id;
  return v_result;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Trava de checkout (2 minutos) e vínculo seguro
-- -----------------------------------------------------------------------------
create function public.billing_claim_checkout(p_business_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with claimed as (
    update public.business_subscriptions
       set checkout_lock_until = now() + interval '2 minutes'
     where business_id = p_business_id
       and (checkout_lock_until is null or checkout_lock_until < now())
    returning 1
  )
  select exists (select 1 from claimed)
$$;

create or replace function public.billing_link_subscription(p_business_id uuid, p_customer_id text, p_subscription_id text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.business_subscriptions
     set asaas_customer_id = p_customer_id,
         asaas_subscription_id = p_subscription_id,
         checkout_lock_until = null,
         status = case when status = 'canceled' then
                    case when trial_ends_at > now() then 'trialing'::public.subscription_status
                         else 'past_due'::public.subscription_status end
                  else status end
   where business_id = p_business_id;
$$;

create function public.billing_release_checkout(p_business_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.business_subscriptions set checkout_lock_until = null where business_id = p_business_id
$$;

-- -----------------------------------------------------------------------------
-- RLS e privilégios
-- -----------------------------------------------------------------------------
alter table public.billing_config enable row level security;
alter table public.billing_payments enable row level security;
-- Sem políticas para authenticated/anon: leitura do plano só via plan_info().
revoke all on public.billing_config, public.billing_payments from anon, authenticated;
grant select on public.billing_config to service_role;
grant select, insert, update on public.billing_payments to service_role;

revoke all on function private.billing_trial_end() from public, anon, authenticated;
revoke all on function private.billing_grace() from public, anon, authenticated;
revoke all on function public.plan_info() from public;
grant execute on function public.plan_info() to anon, authenticated, service_role;

revoke all on function public.billing_apply_event(text, text, text, date, text, numeric) from public, anon, authenticated;
grant execute on function public.billing_apply_event(text, text, text, date, text, numeric) to service_role;
revoke all on function public.billing_claim_checkout(uuid) from public, anon, authenticated;
grant execute on function public.billing_claim_checkout(uuid) to service_role;
revoke all on function public.billing_release_checkout(uuid) from public, anon, authenticated;
grant execute on function public.billing_release_checkout(uuid) to service_role;
