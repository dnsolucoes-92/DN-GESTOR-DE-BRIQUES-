-- =============================================================================
-- BOM NEGÓCIO — Painel administrativo da plataforma (SaaS)
--
-- * Quem é administrador fica em private.platform_admins (schema não exposto
--   pela API). Só é possível incluir alguém com acesso direto ao banco (SQL do
--   dono do projeto): nenhum usuário consegue se promover pela aplicação.
-- * O painel vê apenas números AGREGADOS da plataforma (contas, assinaturas,
--   receita da assinatura, eventos de cobrança). Nunca as compras, vendas,
--   estoque ou dinheiro dos assinantes.
-- * Toda consulta e ação administrativa é registrada em admin_audit_logs
--   (imutável). Ação sensível (alterar o plano) exige justificativa e login com
--   segundo fator (MFA, aal2).
-- =============================================================================

create table private.platform_admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now()
);

create table public.admin_audit_logs (
  id          bigint generated always as identity primary key,
  admin_id    uuid not null,
  action      text not null check (char_length(action) between 1 and 60),
  reason      text check (reason is null or char_length(reason) <= 500),
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index admin_audit_logs_created_idx on public.admin_audit_logs (created_at desc);
create trigger admin_audit_logs_immutable before update or delete on public.admin_audit_logs
  for each row execute function private.prevent_modification();

create function private.assert_platform_admin(p_require_mfa boolean default false)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not exists (select 1 from private.platform_admins where user_id = v_uid) then
    raise exception 'Acesso restrito à administração da plataforma.' using errcode = '42501';
  end if;
  if p_require_mfa and coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Confirme o segundo fator (código do aplicativo autenticador) para esta ação.' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

-- Usado pela interface só para decidir se mostra o link do painel.
create function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from private.platform_admins where user_id = auth.uid()) $$;

create function public.admin_overview()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.assert_platform_admin(false);
  v_grace  interval := private.billing_grace();
  v_result jsonb;
begin
  insert into public.admin_audit_logs (admin_id, action) values (v_uid, 'view_overview');

  with subs as (
    select s.*,
           case
             when s.paid_until is not null and s.paid_until > now() and s.status <> 'canceled' then 'active'
             when s.trial_ends_at > now() and s.status <> 'canceled' then 'trialing'
             when s.status = 'canceled' then 'canceled'
             when s.paid_until is not null and s.paid_until + v_grace > now() then 'grace'
             else 'past_due'
           end as phase
    from public.business_subscriptions s
  )
  select jsonb_build_object(
    'generated_at', now(),
    'users_total', (select count(*) from auth.users),
    'users_last_30d', (select count(*) from auth.users where created_at > now() - interval '30 days'),
    'businesses_total', (select count(*) from public.businesses),
    'subscriptions', (select jsonb_build_object(
        'active', count(*) filter (where phase = 'active'),
        'trialing', count(*) filter (where phase = 'trialing'),
        'grace', count(*) filter (where phase = 'grace'),
        'past_due', count(*) filter (where phase = 'past_due'),
        'canceled', count(*) filter (where phase = 'canceled'),
        'with_provider', count(*) filter (where asaas_subscription_id is not null)) from subs),
    'mrr_contracted', (select count(*) from subs where phase = 'active') * (select plan_price from public.billing_config),
    'revenue_received_30d', (select coalesce(sum(value), 0) from public.billing_payments
                              where state = 'paid' and created_at > now() - interval '30 days'),
    'revenue_received_total', (select coalesce(sum(value), 0) from public.billing_payments where state = 'paid'),
    'refunds_total', (select count(*) from public.billing_payments where state = 'refunded'),
    'plan', public.plan_info(),
    'recent_events', (select coalesce(jsonb_agg(e order by e.received_at desc), '[]'::jsonb) from (
        select id, event, result, received_at from public.billing_events order by received_at desc limit 30) e),
    'failed_events', (select coalesce(jsonb_agg(e order by e.received_at desc), '[]'::jsonb) from (
        select id, event, result, received_at from public.billing_events
         where result in ('invalid', 'unknown_subscription', 'underpaid')
         order by received_at desc limit 30) e),
    'audit', (select coalesce(jsonb_agg(a order by a.created_at desc), '[]'::jsonb) from (
        select action, reason, created_at from public.admin_audit_logs order by created_at desc limit 20) a)
  ) into v_result;
  return v_result;
end;
$$;

-- Alteração do plano: só para NOVAS assinaturas e para os cálculos de acesso
-- (carência). Assinaturas já criadas no Asaas mantêm o valor contratado lá.
create function public.admin_update_plan(p_price numeric, p_trial_days int, p_grace_days int, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.assert_platform_admin(true);
  v_reason text := private.clean_text(p_reason, 500);
  v_before jsonb := public.plan_info();
begin
  if v_reason is null or char_length(v_reason) < 5 then
    raise exception 'Explique o motivo da alteração (mínimo 5 caracteres).';
  end if;
  update public.billing_config
     set plan_price = private.money(p_price, 'O preço', false),
         trial_days = p_trial_days,
         grace_days = p_grace_days;
  insert into public.admin_audit_logs (admin_id, action, reason, details)
  values (v_uid, 'update_plan', v_reason, jsonb_build_object('before', v_before, 'after', public.plan_info()));
  return public.plan_info();
end;
$$;

alter table public.admin_audit_logs enable row level security;
revoke all on public.admin_audit_logs from anon, authenticated;
revoke all on table private.platform_admins from public, anon, authenticated;

revoke all on function private.assert_platform_admin(boolean) from public, anon, authenticated;
revoke all on function public.is_platform_admin() from public, anon;
revoke all on function public.admin_overview() from public, anon;
revoke all on function public.admin_update_plan(numeric, int, int, text) from public, anon;
grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_update_plan(numeric, int, int, text) to authenticated;
