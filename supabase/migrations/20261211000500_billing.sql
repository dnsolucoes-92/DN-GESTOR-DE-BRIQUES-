-- =============================================================================
-- Organizador de Briques — Assinatura (Asaas)
--
-- Modelo: cada negócio tem uma assinatura. Ao ser criado, ganha 14 dias de
-- teste. Depois, precisa de pagamento em dia (R$ 49,90/mês via Asaas).
--
-- Sem assinatura ativa o negócio fica em MODO LEITURA: todos os dados
-- continuam visíveis (nada é apagado nem "sequestrado"), mas compras, vendas,
-- estoque e financeiro não podem ser alterados. A gestão de membros e das
-- configurações continua liberada, assim como assinar.
--
-- A tabela de assinatura só é escrita pelo servidor (Edge Functions com a
-- service_role), nunca pelo navegador.
-- =============================================================================

create type public.subscription_status as enum ('trialing', 'active', 'past_due', 'canceled');

create table public.business_subscriptions (
  business_id            uuid primary key references public.businesses (id) on delete cascade,
  status                 public.subscription_status not null default 'trialing',
  trial_ends_at          timestamptz not null default (now() + interval '14 days'),
  paid_until             timestamptz,
  asaas_customer_id      text,
  asaas_subscription_id  text unique,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create trigger business_subscriptions_touch before update on public.business_subscriptions
  for each row execute function private.touch_updated_at();

-- Eventos de webhook já processados (idempotência: o Asaas pode reenviar).
create table public.billing_events (
  id           text primary key,
  event        text not null,
  business_id  uuid references public.businesses (id) on delete set null,
  received_at  timestamptz not null default now()
);

-- Negócios já existentes ganham o período de teste a partir de agora.
insert into public.business_subscriptions (business_id)
select id from public.businesses
on conflict do nothing;

-- Tolerância após o vencimento (compensação de boleto pode levar dias úteis).
create function private.billing_grace()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '3 days' $$;

create function private.business_has_access(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.business_subscriptions s
    where s.business_id = p_business_id
      and (s.trial_ends_at > now() or s.paid_until + private.billing_grace() > now())
  );
$$;

-- Negócios em que o usuário pode ESCREVER: papel suficiente + assinatura ok.
create function private.writable_business_ids(p_min public.member_role default 'operator')
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.business_id
  from public.business_members m
  join public.business_subscriptions s on s.business_id = m.business_id
  where m.user_id = auth.uid()
    and private.role_rank(m.role) >= private.role_rank(p_min)
    and (s.trial_ends_at > now() or s.paid_until + private.billing_grace() > now());
$$;

-- assert_role passa a exigir assinatura ativa para operações de 'operator'
-- (compras, vendas, estoque, financeiro). Leitura ('viewer') e gestão
-- ('admin': membros, configurações) não dependem da assinatura.
create or replace function private.assert_role(p_business_id uuid, p_min public.member_role)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Sessão expirada. Entre novamente.' using errcode = '42501';
  end if;

  if p_business_id is null or not exists (
    select 1
    from public.business_members m
    where m.business_id = p_business_id
      and m.user_id = v_uid
      and private.role_rank(m.role) >= private.role_rank(p_min)
  ) then
    raise exception 'Você não tem permissão para esta operação neste negócio.'
      using errcode = '42501';
  end if;

  if p_min = 'operator' and not private.business_has_access(p_business_id) then
    raise exception 'A assinatura deste negócio não está ativa. Seus dados continuam disponíveis para consulta; assine em Configurações para voltar a registrar operações.'
      using errcode = 'PT402';
  end if;

  return v_uid;
end;
$$;

-- create_business também cria a assinatura em teste.
create or replace function public.create_business(
  p_name text,
  p_segment text default null,
  p_categories text[] default null,
  p_module_expenses boolean default false,
  p_module_contacts boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_name text := private.clean_text(p_name, 120);
  v_id   uuid;
  v_cat  text;
begin
  if v_uid is null then
    raise exception 'Sessão expirada. Entre novamente.' using errcode = '42501';
  end if;
  if v_name is null then
    raise exception 'Informe o nome do negócio.';
  end if;
  if (select count(*) from public.business_members where user_id = v_uid and role = 'owner') >= 20 then
    raise exception 'Limite de negócios por usuário atingido.';
  end if;
  if coalesce(array_length(p_categories, 1), 0) > 50 then
    raise exception 'Escolha no máximo 50 categorias.';
  end if;

  insert into public.businesses (name, segment, module_expenses, module_contacts, created_by)
  values (v_name, private.clean_text(p_segment, 60), coalesce(p_module_expenses, false),
          coalesce(p_module_contacts, false), v_uid)
  returning id into v_id;

  insert into public.business_members (business_id, user_id, role)
  values (v_id, v_uid, 'owner');

  insert into public.business_subscriptions (business_id) values (v_id);

  foreach v_cat in array coalesce(p_categories, '{}'::text[])
  loop
    v_cat := private.clean_text(v_cat, 60);
    if v_cat is not null then
      insert into public.categories (business_id, name) values (v_id, v_cat)
      on conflict (business_id, lower(btrim(name))) do nothing;
    end if;
  end loop;

  return v_id;
end;
$$;

-- Escritas diretas (cadastros simples) também exigem assinatura ativa.
drop policy contacts_insert on public.contacts;
drop policy contacts_update on public.contacts;
drop policy categories_insert on public.categories;
drop policy categories_update on public.categories;
drop policy inventory_items_update on public.inventory_items;
drop policy expenses_insert on public.expenses;
drop policy expenses_update on public.expenses;

create policy contacts_insert on public.contacts for insert to authenticated
  with check (business_id in (select private.writable_business_ids('operator')));
create policy contacts_update on public.contacts for update to authenticated
  using (business_id in (select private.writable_business_ids('operator')))
  with check (business_id in (select private.writable_business_ids('operator')));
create policy categories_insert on public.categories for insert to authenticated
  with check (business_id in (select private.writable_business_ids('operator')));
create policy categories_update on public.categories for update to authenticated
  using (business_id in (select private.writable_business_ids('operator')))
  with check (business_id in (select private.writable_business_ids('operator')));
create policy inventory_items_update on public.inventory_items for update to authenticated
  using (business_id in (select private.writable_business_ids('operator')))
  with check (business_id in (select private.writable_business_ids('operator')));
create policy expenses_insert on public.expenses for insert to authenticated
  with check (business_id in (select private.writable_business_ids('operator')));
create policy expenses_update on public.expenses for update to authenticated
  using (business_id in (select private.writable_business_ids('operator')))
  with check (business_id in (select private.writable_business_ids('operator')));

-- -----------------------------------------------------------------------------
-- Funções usadas SOMENTE pelas Edge Functions (service_role)
-- -----------------------------------------------------------------------------

-- Vincula cliente/assinatura do Asaas ao negócio.
create function public.billing_link_subscription(p_business_id uuid, p_customer_id text, p_subscription_id text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.business_subscriptions
     set asaas_customer_id = p_customer_id,
         asaas_subscription_id = p_subscription_id,
         status = case when status = 'canceled' then
                    case when trial_ends_at > now() then 'trialing'::public.subscription_status
                         else 'past_due'::public.subscription_status end
                  else status end
   where business_id = p_business_id;
$$;

-- Aplica um evento do Asaas de forma idempotente. Retorna 'ok', 'duplicate',
-- 'unknown_subscription', 'invalid' ou 'ignored'.
create function public.billing_apply_event(
  p_event_id text,
  p_event text,
  p_subscription_id text,
  p_due_date date
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business uuid;
begin
  if p_event_id is null or p_event is null then
    raise exception 'Evento inválido.';
  end if;

  select business_id into v_business from public.business_subscriptions
   where asaas_subscription_id = p_subscription_id
   for update;

  insert into public.billing_events (id, event, business_id)
  values (p_event_id, p_event, v_business)
  on conflict (id) do nothing;
  if not found then
    return 'duplicate';
  end if;

  if v_business is null then
    return 'unknown_subscription';
  end if;

  if p_event in ('PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED') then
    if p_due_date is null then
      -- Não lança: um erro faria o Asaas reenviar para sempre o mesmo evento irrecuperável.
      return 'invalid';
    end if;
    -- O pagamento cobre um mês a partir do vencimento da cobrança (meia-noite de São Paulo).
    -- greatest() torna CONFIRMED + RECEIVED do mesmo pagamento idempotentes.
    update public.business_subscriptions
       set status = 'active',
           paid_until = greatest(coalesce(paid_until, '-infinity'), ((p_due_date + interval '1 month')::timestamp at time zone 'America/Sao_Paulo'))
     where business_id = v_business;
  elsif p_event in ('PAYMENT_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED') then
    update public.business_subscriptions
       set paid_until = least(paid_until, p_due_date::timestamp at time zone 'America/Sao_Paulo'),
           status = case when least(paid_until, p_due_date::timestamp at time zone 'America/Sao_Paulo') + private.billing_grace() > now()
                         then status else 'past_due' end
     where business_id = v_business;
  elsif p_event = 'PAYMENT_OVERDUE' then
    update public.business_subscriptions
       set status = 'past_due'
     where business_id = v_business
       and (paid_until is null or paid_until + private.billing_grace() <= now())
       and trial_ends_at <= now();
  elsif p_event in ('SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED') then
    update public.business_subscriptions
       set status = 'canceled'
     where business_id = v_business;
  else
    return 'ignored';
  end if;

  return 'ok';
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS e privilégios
-- -----------------------------------------------------------------------------
alter table public.business_subscriptions enable row level security;
alter table public.billing_events enable row level security;

create policy business_subscriptions_select on public.business_subscriptions for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));
-- billing_events: sem políticas para authenticated (só service_role lê/escreve).

revoke all on public.business_subscriptions, public.billing_events from anon, authenticated;
grant select (business_id, status, trial_ends_at, paid_until, asaas_subscription_id, updated_at)
  on public.business_subscriptions to authenticated;

revoke all on function private.billing_grace() from public, anon, authenticated;
revoke all on function private.business_has_access(uuid) from public, anon, authenticated;
grant execute on function private.writable_business_ids(public.member_role) to authenticated;
revoke all on function private.writable_business_ids(public.member_role) from public, anon;

revoke all on function public.billing_link_subscription(uuid, text, text) from public, anon, authenticated;
revoke all on function public.billing_apply_event(text, text, text, date) from public, anon, authenticated;
grant execute on function public.billing_link_subscription(uuid, text, text) to service_role;
grant execute on function public.billing_apply_event(text, text, text, date) to service_role;
grant select, insert, update on public.business_subscriptions, public.billing_events to service_role;
