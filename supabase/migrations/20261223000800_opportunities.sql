-- =============================================================================
-- BOM NEGÓCIO — Oportunidades e preço mínimo
--
-- Oportunidade = um bem que a pessoa viu à venda e está avaliando. Não é
-- estoque e não gera dinheiro nenhum: só quando é CONVERTIDA em aquisição vira
-- uma mercadoria (inventory_items), pela mesma transação do cadastro manual
-- (inventory_item_register).
--
-- Estados e transições (validados aqui, nunca só na interface):
--   watching ──oferta──► negotiating
--   watching|negotiating ──descartar──► discarded ──reabrir──► watching
--   watching|negotiating ──converter──► acquired (terminal; guarda o id da mercadoria)
--
-- Escrita somente por RPC (SECURITY DEFINER + assert_role, que também aplica o
-- modo somente consulta da assinatura). Leitura: membros do negócio (RLS).
-- =============================================================================

create type public.opportunity_status as enum ('watching', 'negotiating', 'acquired', 'discarded');

create table public.opportunities (
  id                   uuid primary key default gen_random_uuid(),
  business_id          uuid not null references public.businesses (id) on delete cascade,
  name                 text not null check (char_length(btrim(name)) between 1 and 160),
  category_id          uuid,
  status               public.opportunity_status not null default 'watching',
  asking_price         numeric(14, 2) check (asking_price is null or asking_price between 0 and 100000000),
  target_price         numeric(14, 2) check (target_price is null or target_price between 0 and 100000000),
  expected_costs       numeric(14, 2) not null default 0 check (expected_costs between 0 and 100000000),
  expected_sale_price  numeric(14, 2) check (expected_sale_price is null or expected_sale_price between 0 and 100000000),
  listing_url          text check (listing_url is null or (char_length(listing_url) <= 500 and listing_url ~* '^https?://')),
  notes                text check (notes is null or char_length(notes) <= 2000),
  inventory_item_id    uuid,
  acquired_at          timestamptz,
  discarded_at         timestamptz,
  discard_reason       text check (discard_reason is null or char_length(discard_reason) <= 500),
  client_ref           uuid,
  created_by           uuid not null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (id, business_id),
  unique (business_id, client_ref),
  unique (inventory_item_id),
  foreign key (category_id, business_id) references public.categories (id, business_id),
  foreign key (inventory_item_id, business_id) references public.inventory_items (id, business_id),
  check ((status = 'acquired') = (inventory_item_id is not null)),
  check (status <> 'discarded' or discarded_at is not null)
);
create index opportunities_business_idx on public.opportunities (business_id, status, created_at desc);
create trigger opportunities_touch before update on public.opportunities
  for each row execute function private.touch_updated_at();

-- Negociação: propostas feitas/recebidas (append-only).
create table public.opportunity_offers (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses (id) on delete cascade,
  opportunity_id   uuid not null,
  side             text not null check (side in ('mine', 'theirs')),
  amount           numeric(14, 2) not null check (amount > 0 and amount <= 100000000),
  note             text check (note is null or char_length(note) <= 500),
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  foreign key (opportunity_id, business_id) references public.opportunities (id, business_id) on delete cascade
);
create index opportunity_offers_opp_idx on public.opportunity_offers (opportunity_id, created_at);
create trigger opportunity_offers_immutable before update or delete on public.opportunity_offers
  for each row execute function private.prevent_modification();

-- Preço mínimo aceitável na venda (descritivo; o cálculo sugerido fica no app).
alter table public.inventory_items
  add column min_price numeric(14, 2) check (min_price is null or min_price between 0 and 100000000);

-- A view expande i.* na criação: recriada para incluir min_price.
drop view public.v_inventory;
create view public.v_inventory with (security_invoker = true) as
select i.*,
       cat.name as category_name,
       case when i.unit_cost is null and i.extra_unit_cost = 0 then null
            else round(coalesce(i.unit_cost, 0) + i.extra_unit_cost, 2) end as unit_total_cost,
       coalesce(ca.total, 0) as cost_additions_total,
       case when i.unit_cost is null and i.extra_unit_cost = 0 then null
            else round(i.quantity_on_hand * (coalesce(i.unit_cost, 0) + i.extra_unit_cost), 2) end as stock_value,
       i.quantity_on_hand * coalesce(i.listed_price, i.suggested_price) as potential_value,
       pu.id as purchase_id,
       c.name as supplier_name,
       o.id as opportunity_id
from public.inventory_items i
left join public.categories cat on cat.id = i.category_id
left join public.purchase_items pi on pi.id = i.purchase_item_id
left join public.purchases pu on pu.id = pi.purchase_id
left join public.contacts c on c.id = pu.contact_id
left join public.opportunities o on o.inventory_item_id = i.id
left join lateral (
  select sum(a.amount) as total
  from public.inventory_cost_additions a
  where a.inventory_item_id = i.id and a.reversed_at is null
) ca on true;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create function private.opt_money(p_value text, p_label text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when private.to_numeric(p_value) is null then null
              else private.money(private.to_numeric(p_value), p_label) end
$$;

-- -----------------------------------------------------------------------------
-- RPCs
-- -----------------------------------------------------------------------------

-- Cria (p_id nulo) ou edita uma oportunidade aberta. Idempotente por client_ref.
create function public.opportunity_save(
  p_business_id uuid,
  p_data jsonb,
  p_id uuid default null,
  p_client_ref uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.assert_role(p_business_id, 'operator');
  v_name     text := private.clean_text(p_data ->> 'name', 160);
  v_category uuid := private.to_uuid(p_data ->> 'category_id');
  v_url      text := private.clean_text(p_data ->> 'listing_url', 500);
  v_costs    numeric := coalesce(private.opt_money(p_data ->> 'expected_costs', 'Os custos previstos'), 0);
  v_id       uuid;
  v_status   public.opportunity_status;
begin
  if v_name is null then
    raise exception 'Informe o que é o bem (ex.: Bicicleta aro 29).';
  end if;
  if v_url is not null and v_url !~* '^https?://' then
    raise exception 'O link do anúncio deve começar com http:// ou https://.';
  end if;
  if v_category is not null and not exists
     (select 1 from public.categories where id = v_category and business_id = p_business_id) then
    raise exception 'Categoria não encontrada.';
  end if;

  if p_id is null then
    if p_client_ref is not null then
      select id into v_id from public.opportunities where business_id = p_business_id and client_ref = p_client_ref;
      if found then return v_id; end if;
    end if;
    insert into public.opportunities
      (business_id, name, category_id, asking_price, target_price, expected_costs, expected_sale_price,
       listing_url, notes, client_ref, created_by)
    values
      (p_business_id, v_name, v_category,
       private.opt_money(p_data ->> 'asking_price', 'O preço anunciado'),
       private.opt_money(p_data ->> 'target_price', 'O preço que pretende pagar'),
       v_costs,
       private.opt_money(p_data ->> 'expected_sale_price', 'O preço de revenda'),
       v_url, private.clean_text(p_data ->> 'notes', 2000), p_client_ref, v_uid)
    returning id into v_id;
    return v_id;
  end if;

  select status into v_status from public.opportunities
   where id = p_id and business_id = p_business_id for update;
  if not found then
    raise exception 'Oportunidade não encontrada.';
  end if;
  if v_status not in ('watching', 'negotiating') then
    raise exception 'Só oportunidades em aberto podem ser editadas.';
  end if;
  update public.opportunities
     set name = v_name, category_id = v_category,
         asking_price = private.opt_money(p_data ->> 'asking_price', 'O preço anunciado'),
         target_price = private.opt_money(p_data ->> 'target_price', 'O preço que pretende pagar'),
         expected_costs = v_costs,
         expected_sale_price = private.opt_money(p_data ->> 'expected_sale_price', 'O preço de revenda'),
         listing_url = v_url, notes = private.clean_text(p_data ->> 'notes', 2000)
   where id = p_id;
  return p_id;
end;
$$;

-- Registra uma proposta (minha ou do vendedor). Passa a "negociando".
create function public.opportunity_add_offer(p_opportunity_id uuid, p_side text, p_amount numeric, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_opp  public.opportunities%rowtype;
  v_uid  uuid;
  v_id   uuid;
begin
  select * into v_opp from public.opportunities where id = p_opportunity_id;
  v_uid := private.assert_role(v_opp.business_id, 'operator');
  select * into v_opp from public.opportunities where id = p_opportunity_id for update;
  if v_opp.status not in ('watching', 'negotiating') then
    raise exception 'Esta oportunidade não está mais em aberto.';
  end if;
  if p_side not in ('mine', 'theirs') then
    raise exception 'Informe se a proposta é sua ou do vendedor.';
  end if;
  insert into public.opportunity_offers (business_id, opportunity_id, side, amount, note, created_by)
  values (v_opp.business_id, v_opp.id, p_side, private.money(p_amount, 'O valor da proposta', false),
          private.clean_text(p_note, 500), v_uid)
  returning id into v_id;
  update public.opportunities set status = 'negotiating' where id = v_opp.id and status = 'watching';
  return v_id;
end;
$$;

create function public.opportunity_discard(p_opportunity_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_opp public.opportunities%rowtype;
begin
  select * into v_opp from public.opportunities where id = p_opportunity_id;
  perform private.assert_role(v_opp.business_id, 'operator');
  select * into v_opp from public.opportunities where id = p_opportunity_id for update;
  if v_opp.status = 'discarded' then
    return; -- idempotente
  end if;
  if v_opp.status <> 'watching' and v_opp.status <> 'negotiating' then
    raise exception 'Oportunidade já comprada não pode ser descartada (cancele a compra pela mercadoria).';
  end if;
  update public.opportunities
     set status = 'discarded', discarded_at = now(), discard_reason = private.clean_text(p_reason, 500)
   where id = v_opp.id;
end;
$$;

create function public.opportunity_reopen(p_opportunity_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_opp public.opportunities%rowtype;
begin
  select * into v_opp from public.opportunities where id = p_opportunity_id;
  perform private.assert_role(v_opp.business_id, 'operator');
  select * into v_opp from public.opportunities where id = p_opportunity_id for update;
  if v_opp.status <> 'discarded' then
    raise exception 'Só oportunidades descartadas podem ser reabertas.';
  end if;
  update public.opportunities
     set status = 'watching', discarded_at = null, discard_reason = null
   where id = v_opp.id;
end;
$$;

-- Comprei! Converte em mercadoria (mesma transação do cadastro manual).
-- p_data: { unit_cost, acquired_on?, listed_price?, cost_additions?: [{amount, description}] }
-- Idempotente: se já foi convertida, devolve a mesma mercadoria.
create function public.opportunity_convert(p_opportunity_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_opp   public.opportunities%rowtype;
  v_item  uuid;
  v_cost  numeric;
  v_notes text;
begin
  select * into v_opp from public.opportunities where id = p_opportunity_id;
  perform private.assert_role(v_opp.business_id, 'operator');
  select * into v_opp from public.opportunities where id = p_opportunity_id for update;

  if v_opp.status = 'acquired' then
    return v_opp.inventory_item_id;
  end if;
  if v_opp.status <> 'watching' and v_opp.status <> 'negotiating' then
    raise exception 'Reabra a oportunidade antes de registrar a compra.';
  end if;

  v_cost := private.to_numeric(p_data ->> 'unit_cost');
  if v_cost is null then
    raise exception 'Informe quanto você pagou.';
  end if;

  v_notes := concat_ws(E'\n', nullif(v_opp.notes, ''),
                       case when v_opp.listing_url is not null then 'Anúncio: ' || v_opp.listing_url end);

  v_item := public.inventory_item_register(v_opp.business_id, jsonb_build_object(
    'name', v_opp.name,
    'category_id', v_opp.category_id,
    'quantity', 1,
    'unit_cost', v_cost::text,
    'acquired_on', coalesce(p_data ->> 'acquired_on', current_date::text),
    -- Ausente: usa a revenda prevista. Enviado vazio (null): a pessoa tirou o preço de propósito.
    'listed_price', case when p_data ? 'listed_price' then p_data ->> 'listed_price'
                         else v_opp.expected_sale_price::text end,
    'notes', nullif(v_notes, ''),
    'cost_additions', coalesce(p_data -> 'cost_additions', '[]'::jsonb)
  ));

  update public.opportunities
     set status = 'acquired', inventory_item_id = v_item, acquired_at = now()
   where id = v_opp.id;
  return v_item;
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS e privilégios
-- -----------------------------------------------------------------------------
alter table public.opportunities enable row level security;
alter table public.opportunity_offers enable row level security;
create policy opportunities_select on public.opportunities for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));
create policy opportunity_offers_select on public.opportunity_offers for select to authenticated
  using (business_id in (select private.member_business_ids('viewer')));

revoke all on public.opportunities, public.opportunity_offers from anon, authenticated;
grant select on public.opportunities, public.opportunity_offers to authenticated;

revoke all on public.v_inventory from anon, authenticated;
grant select on public.v_inventory to authenticated;
grant update (min_price) on public.inventory_items to authenticated;

revoke all on function private.opt_money(text, text) from public, anon, authenticated;
revoke all on function public.opportunity_save(uuid, jsonb, uuid, uuid) from public, anon;
revoke all on function public.opportunity_add_offer(uuid, text, numeric, text) from public, anon;
revoke all on function public.opportunity_discard(uuid, text) from public, anon;
revoke all on function public.opportunity_reopen(uuid) from public, anon;
revoke all on function public.opportunity_convert(uuid, jsonb) from public, anon;
grant execute on function public.opportunity_save(uuid, jsonb, uuid, uuid) to authenticated;
grant execute on function public.opportunity_add_offer(uuid, text, numeric, text) to authenticated;
grant execute on function public.opportunity_discard(uuid, text) to authenticated;
grant execute on function public.opportunity_reopen(uuid) to authenticated;
grant execute on function public.opportunity_convert(uuid, jsonb) to authenticated;
