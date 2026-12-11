-- =============================================================================
-- Organizador de Briques — Configuração self-service (SaaS)
--
-- Cada cliente monta a estrutura do próprio negócio no primeiro acesso:
--   * segmento (o que compra e vende) -> categorias sugeridas;
--   * módulos opcionais (despesas, contatos), desligados por padrão para
--     manter o foco em comprar e vender.
-- Desligar um módulo só o esconde da interface; nenhum dado é apagado.
-- =============================================================================

alter table public.businesses
  add column segment text check (segment is null or char_length(segment) <= 60),
  add column module_expenses boolean not null default false,
  add column module_contacts boolean not null default false;

-- Negócios criados antes desta migration mantêm tudo visível.
update public.businesses set module_expenses = true, module_contacts = true;

-- Substitui create_business(text) por uma versão que já monta a estrutura.
-- (Ainda não há ambiente publicado que dependa da assinatura antiga.)
drop function public.create_business(text);

create function public.create_business(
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

  -- Categorias iniciais (ignora vazias e repetidas).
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

revoke all on function public.create_business(text, text, text[], boolean, boolean) from public, anon;
grant execute on function public.create_business(text, text, text[], boolean, boolean) to authenticated;

-- Admins ajustam a estrutura do negócio (nome, segmento, módulos).
grant update (segment, module_expenses, module_contacts) on public.businesses to authenticated;

-- Categorias: podem ser excluídas se nenhuma mercadoria/compra as usar
-- (a FK impede excluir categoria em uso).
create policy categories_delete on public.categories for delete to authenticated
  using (business_id in (select private.member_business_ids('admin')));
grant delete on public.categories to authenticated;
