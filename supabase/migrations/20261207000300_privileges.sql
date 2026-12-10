-- =============================================================================
-- Organizador de Briques — Privilégios explícitos
--
-- O Supabase concede, por padrão, ALL em tabelas e funções do schema public
-- para anon/authenticated. Aqui revogamos tudo e concedemos apenas o mínimo:
--   * anon: nada.
--   * authenticated: leitura (filtrada por RLS), escrita apenas em colunas de
--     cadastros simples, e EXECUTE nas RPCs públicas.
-- Operações de estoque e financeiro só acontecem via RPCs SECURITY DEFINER.
-- =============================================================================

revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
revoke all on schema private from public, anon, authenticated;

-- As políticas RLS chamam private.member_business_ids como o usuário.
grant usage on schema private to authenticated;
grant execute on function private.member_business_ids(public.member_role) to authenticated;
grant execute on function private.role_rank(public.member_role) to authenticated;

-- Leitura
grant select on
  public.businesses, public.business_members, public.contacts, public.categories,
  public.inventory_items, public.purchases, public.purchase_items, public.sales,
  public.sale_items, public.stock_movements, public.operation_payments,
  public.payment_reversals, public.expenses,
  public.v_payments, public.v_sales, public.v_purchases, public.v_inventory
to authenticated;

-- Escrita por coluna (created_by, quantidades, custos e status ficam protegidos)
grant update (name) on public.businesses to authenticated;

grant insert (business_id, name, phone, notes) on public.contacts to authenticated;
grant update (name, phone, notes, archived_at) on public.contacts to authenticated;

grant insert (business_id, name) on public.categories to authenticated;
grant update (name) on public.categories to authenticated;

grant update (name, category_id, description, unit_cost, suggested_price, listed_price, notes, archived_at)
  on public.inventory_items to authenticated;

grant insert (business_id, description, amount, expense_date, category, notes) on public.expenses to authenticated;
grant update (description, expense_date, category, notes) on public.expenses to authenticated;

-- RPCs públicas
grant execute on function
  public.create_business(text),
  public.list_business_members(uuid),
  public.add_business_member(uuid, text, public.member_role),
  public.update_business_member_role(uuid, uuid, public.member_role),
  public.remove_business_member(uuid, uuid),
  public.inventory_item_create(uuid, jsonb),
  public.stock_adjust(uuid, int, text),
  public.purchase_save(uuid, jsonb, uuid, boolean),
  public.purchase_confirm(uuid, jsonb),
  public.purchase_discard_draft(uuid),
  public.purchase_cancel(uuid, text, boolean),
  public.sale_save(uuid, jsonb, uuid, boolean),
  public.sale_confirm(uuid, jsonb),
  public.sale_discard_draft(uuid),
  public.sale_cancel(uuid, text, boolean, boolean),
  public.payment_register(uuid, uuid, jsonb),
  public.payment_reverse(uuid, text),
  public.expense_cancel(uuid, text),
  public.business_summary(uuid, date, date)
to authenticated;
