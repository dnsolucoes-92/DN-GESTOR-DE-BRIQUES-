-- =============================================================================
-- Organizador de Briques — Fase 1: Fundação
-- Negócios, membros, papéis, helpers de autorização.
--
-- Convenções:
--   * Toda função SECURITY DEFINER usa search_path = '' e nomes qualificados.
--   * Helpers internos ficam no schema "private" (não exposto pela API).
--   * Mensagens de erro em português, pensadas para serem exibidas ao usuário.
-- =============================================================================

create schema if not exists private;

-- -----------------------------------------------------------------------------
-- Tipos
-- -----------------------------------------------------------------------------
create type public.member_role as enum ('owner', 'admin', 'operator', 'viewer');

-- -----------------------------------------------------------------------------
-- Tabelas
-- -----------------------------------------------------------------------------
create table public.businesses (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  created_by  uuid not null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.business_members (
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.member_role not null,
  created_at  timestamptz not null default now(),
  primary key (business_id, user_id)
);

create index business_members_user_idx on public.business_members (user_id);

-- -----------------------------------------------------------------------------
-- Helpers genéricos
-- -----------------------------------------------------------------------------
create function private.role_rank(p_role public.member_role)
returns int
language sql
immutable
set search_path = ''
as $$
  select case p_role
    when 'owner' then 4
    when 'admin' then 3
    when 'operator' then 2
    else 1
  end;
$$;

-- IDs dos negócios em que o usuário atual tem pelo menos o papel informado.
-- Usado nas políticas RLS no formato "business_id in (select ...)", que o
-- Postgres avalia uma única vez por consulta (initplan).
create function private.member_business_ids(p_min public.member_role default 'viewer')
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.business_id
  from public.business_members m
  where m.user_id = auth.uid()
    and private.role_rank(m.role) >= private.role_rank(p_min);
$$;

-- Garante usuário autenticado com o papel mínimo no negócio. Retorna o uid.
create function private.assert_role(p_business_id uuid, p_min public.member_role)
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

  return v_uid;
end;
$$;

-- Conversões tolerantes: retornam NULL para entradas inválidas em vez de
-- estourar erros de cast ilegíveis para o usuário.
create function private.to_numeric(p_value text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case
    when p_value ~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$' then p_value::numeric
    else null
  end;
$$;

create function private.to_int(p_value text)
returns int
language sql
immutable
set search_path = ''
as $$
  select case
    when p_value ~ '^\s*-?[0-9]{1,9}\s*$' then p_value::int
    else null
  end;
$$;

create function private.to_uuid(p_value text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_value::uuid
    else null
  end;
$$;

create function private.to_date(p_value text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null or btrim(p_value) = '' then
    return null;
  end if;
  if p_value !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Data inválida: %', p_value;
  end if;
  return p_value::date;
exception
  when datetime_field_overflow or invalid_datetime_format then
    raise exception 'Data inválida: %', p_value;
end;
$$;

-- Valida um valor monetário: não negativo, no máximo 2 casas decimais.
create function private.money(p_value numeric, p_label text, p_allow_zero boolean default true)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null then
    raise exception '% é obrigatório.', p_label;
  end if;
  if p_value < 0 or (not p_allow_zero and p_value = 0) then
    raise exception '% deve ser maior que zero.', p_label;
  end if;
  if p_value <> round(p_value, 2) then
    raise exception '% deve ter no máximo 2 casas decimais.', p_label;
  end if;
  if p_value > 999999999999.99 then
    raise exception '% está acima do limite permitido.', p_label;
  end if;
  return p_value;
end;
$$;

create function private.clean_text(p_value text, p_max int)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := nullif(btrim(coalesce(p_value, '')), '');
begin
  if v is not null and char_length(v) > p_max then
    raise exception 'Texto muito longo (máximo de % caracteres).', p_max;
  end if;
  return v;
end;
$$;

-- Trigger: mantém updated_at.
create function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Trigger: impede alteração/exclusão de registros históricos imutáveis.
create function private.prevent_modification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Registros de % não podem ser alterados ou excluídos. Use um estorno ou ajuste.',
    tg_table_name using errcode = '42501';
end;
$$;

create trigger businesses_touch before update on public.businesses
  for each row execute function private.touch_updated_at();

-- -----------------------------------------------------------------------------
-- RPCs: negócios e membros
-- -----------------------------------------------------------------------------
create function public.create_business(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_name text := private.clean_text(p_name, 120);
  v_id   uuid;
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

  insert into public.businesses (name, created_by) values (v_name, v_uid)
  returning id into v_id;

  insert into public.business_members (business_id, user_id, role)
  values (v_id, v_uid, 'owner');

  return v_id;
end;
$$;

-- Lista membros com e-mail (auth.users não é acessível diretamente).
create function public.list_business_members(p_business_id uuid)
returns table (user_id uuid, email text, role public.member_role, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.assert_role(p_business_id, 'viewer');
  return query
    select m.user_id, u.email::text, m.role, m.created_at
    from public.business_members m
    join auth.users u on u.id = m.user_id
    where m.business_id = p_business_id
    order by private.role_rank(m.role) desc, u.email;
end;
$$;

-- Regras de titularidade:
--   * owner: gerencia qualquer papel.
--   * admin: gerencia apenas operator/viewer e só atribui operator/viewer.
--   * ninguém altera o próprio papel, exceto um owner rebaixando a si mesmo
--     quando existe outro owner.
--   * o negócio sempre mantém pelo menos um owner.
create function public.add_business_member(p_business_id uuid, p_email text, p_role public.member_role)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid;
  v_my_role   public.member_role;
  v_target    uuid;
begin
  v_uid := private.assert_role(p_business_id, 'admin');
  select role into v_my_role from public.business_members
   where business_id = p_business_id and user_id = v_uid;

  if p_role is null then
    raise exception 'Informe o papel do membro.';
  end if;
  if v_my_role <> 'owner' and p_role in ('owner', 'admin') then
    raise exception 'Somente o proprietário pode conceder este papel.' using errcode = '42501';
  end if;

  select id into v_target from auth.users
   where lower(email) = lower(btrim(coalesce(p_email, '')));
  if v_target is null then
    raise exception 'Nenhuma conta encontrada com este e-mail. Peça para a pessoa criar uma conta primeiro.';
  end if;

  if exists (select 1 from public.business_members
              where business_id = p_business_id and user_id = v_target) then
    raise exception 'Esta pessoa já faz parte do negócio.';
  end if;

  insert into public.business_members (business_id, user_id, role)
  values (p_business_id, v_target, p_role);

  return v_target;
end;
$$;

create function public.update_business_member_role(p_business_id uuid, p_user_id uuid, p_role public.member_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid         uuid;
  v_my_role     public.member_role;
  v_target_role public.member_role;
begin
  v_uid := private.assert_role(p_business_id, 'admin');

  -- Serializa alterações de membros do mesmo negócio.
  perform 1 from public.businesses where id = p_business_id for update;

  select role into v_my_role from public.business_members
   where business_id = p_business_id and user_id = v_uid;
  select role into v_target_role from public.business_members
   where business_id = p_business_id and user_id = p_user_id;

  if v_target_role is null then
    raise exception 'Membro não encontrado.';
  end if;
  if p_role is null then
    raise exception 'Informe o papel do membro.';
  end if;

  if p_user_id = v_uid and v_my_role <> 'owner' then
    raise exception 'Você não pode alterar o seu próprio papel.' using errcode = '42501';
  end if;

  if v_my_role <> 'owner' and (v_target_role in ('owner', 'admin') or p_role in ('owner', 'admin')) then
    raise exception 'Somente o proprietário pode alterar proprietários e administradores.'
      using errcode = '42501';
  end if;

  if v_target_role = 'owner' and p_role <> 'owner' and (
    select count(*) from public.business_members
     where business_id = p_business_id and role = 'owner'
  ) <= 1 then
    raise exception 'O negócio precisa ter pelo menos um proprietário.';
  end if;

  update public.business_members set role = p_role
   where business_id = p_business_id and user_id = p_user_id;
end;
$$;

create function public.remove_business_member(p_business_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid         uuid;
  v_my_role     public.member_role;
  v_target_role public.member_role;
begin
  v_uid := private.assert_role(p_business_id, 'viewer');

  perform 1 from public.businesses where id = p_business_id for update;

  select role into v_my_role from public.business_members
   where business_id = p_business_id and user_id = v_uid;
  select role into v_target_role from public.business_members
   where business_id = p_business_id and user_id = p_user_id;

  if v_target_role is null then
    raise exception 'Membro não encontrado.';
  end if;

  if p_user_id <> v_uid then
    if private.role_rank(v_my_role) < private.role_rank('admin') then
      raise exception 'Você não tem permissão para remover membros.' using errcode = '42501';
    end if;
    if v_my_role <> 'owner' and v_target_role in ('owner', 'admin') then
      raise exception 'Somente o proprietário pode remover proprietários e administradores.'
        using errcode = '42501';
    end if;
  end if;

  if v_target_role = 'owner' and (
    select count(*) from public.business_members
     where business_id = p_business_id and role = 'owner'
  ) <= 1 then
    raise exception 'O negócio precisa ter pelo menos um proprietário.';
  end if;

  delete from public.business_members
   where business_id = p_business_id and user_id = p_user_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.businesses enable row level security;
alter table public.business_members enable row level security;

create policy businesses_select on public.businesses for select to authenticated
  using (id in (select private.member_business_ids('viewer')));

create policy businesses_update on public.businesses for update to authenticated
  using (id in (select private.member_business_ids('admin')))
  with check (id in (select private.member_business_ids('admin')));

create policy business_members_select on public.business_members for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));
