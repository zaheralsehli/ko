-- Standard expense categories, so that "كهربا" and "الكهرباء" land in one report line.
-- Normalised keys are computed by lib/arabic-normalize.ts; the database only stores them.
begin;

create table if not exists public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 60),
  normalized text not null unique,
  active boolean not null default true,
  merged_into uuid references public.expense_categories(id),
  sort_order int not null default 100,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists public.expense_category_aliases (
  normalized text primary key,
  category_id uuid not null references public.expense_categories(id) on delete cascade,
  label text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.voucher_expense_categories (
  voucher_id uuid primary key references public.financial_vouchers(id) on delete cascade,
  category_id uuid not null references public.expense_categories(id),
  typed_text text,
  assigned_by uuid references public.profiles(id),
  assigned_at timestamptz not null default now()
);
create index if not exists voucher_expense_categories_category on public.voucher_expense_categories(category_id);

alter table public.expense_categories enable row level security;
alter table public.expense_category_aliases enable row level security;
alter table public.voucher_expense_categories enable row level security;
revoke all on public.expense_categories, public.expense_category_aliases, public.voucher_expense_categories from public, anon, authenticated;
grant select, insert, update on public.expense_categories, public.expense_category_aliases, public.voucher_expense_categories to service_role;
grant delete on public.expense_category_aliases to service_role;

-- Creates the expense voucher and its category link in one transaction.
create or replace function public.finance_create_expense(p_data jsonb, p_key text, p_actor uuid, p_category uuid, p_typed text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Service only'; end if;
  if p_data->>'direction' <> 'expense' or p_data->>'category' <> 'operating_expense'
    or not exists (select from expense_categories c where c.id = p_category and c.active) then
    raise exception 'Invalid expense category';
  end if;
  v := finance_create_manual_voucher(p_data, p_key, p_actor);
  insert into voucher_expense_categories(voucher_id, category_id, typed_text, assigned_by)
    values ((v->>'id')::uuid, p_category, left(p_typed, 160), p_actor)
    on conflict (voucher_id) do nothing;
  return v;
end $$;
revoke all on function public.finance_create_expense(jsonb, text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.finance_create_expense(jsonb, text, uuid, uuid, text) to service_role;

-- Moves every voucher and alias of one category into another.
create or replace function public.finance_merge_expense_categories(p_from uuid, p_into uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare moved int;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Service only'; end if;
  if not exists (select from profiles where id = p_actor and active and role = 'admin') then raise exception 'Denied'; end if;
  if p_from = p_into or not exists (select from expense_categories where id = p_into and active)
    or not exists (select from expense_categories where id = p_from and active) then raise exception 'Invalid merge'; end if;
  update voucher_expense_categories set category_id = p_into where category_id = p_from;
  get diagnostics moved = row_count;
  update expense_category_aliases set category_id = p_into where category_id = p_from;
  insert into expense_category_aliases(normalized, category_id, label)
    select normalized, p_into, name from expense_categories where id = p_from
    on conflict (normalized) do update set category_id = excluded.category_id;
  update expense_categories set active = false, merged_into = p_into where id = p_from;
  insert into audit_logs(actor_id, action, entity_type, entity_id, metadata)
    values (p_actor, 'merge_expense_category', 'expense_categories', p_from, jsonb_build_object('into', p_into, 'vouchers', moved));
  return jsonb_build_object('moved', moved);
end $$;
revoke all on function public.finance_merge_expense_categories(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.finance_merge_expense_categories(uuid, uuid, uuid) to service_role;

-- One row per posted operating expense (reversals count negative), with its category.
create or replace view public.expense_category_lines as
select v.id voucher_id, v.voucher_number, v.occurred_at,
  (v.occurred_at at time zone 'Asia/Damascus')::date business_day,
  v.department, v.title,
  case when v.direction = 'expense' then v.amount else -v.amount end amount,
  c.id category_id, coalesce(c.name, 'غير مصنّف') category_name
from public.financial_vouchers v
left join public.voucher_expense_categories m
  on m.voucher_id = case when v.voucher_type = 'adjustment' then v.related_voucher_id else v.id end
left join public.expense_categories c on c.id = m.category_id
where v.category = 'operating_expense' and v.status in ('approved','paid')
  and (v.direction = 'expense' or v.voucher_type = 'adjustment');
revoke all on public.expense_category_lines from public, anon, authenticated;
grant select on public.expense_category_lines to service_role;

notify pgrst, 'reload schema';
commit;
