begin;
alter table public.staff add column if not exists department text check (department in ('men','women')),
  add column if not exists supervises boolean not null default false;
alter table public.financial_vouchers add column if not exists department text check (department in ('men','women'));
update public.financial_vouchers v set department=s.department from public.staff s
where s.id=v.coach_id and s.department is not null and v.department is null;

create or replace view public.department_balances as
select d.department,a.id,a.code,a.name,a.kind,a.currency,
  coalesce(sum(case when l.line_type='debit' then l.amount else -l.amount end)
    filter (where v.department=d.department),0) balance
from public.finance_accounts a cross join (values ('men'),('women')) d(department)
left join public.financial_transaction_lines l on l.account_id=a.id
left join public.financial_vouchers v on v.id=l.voucher_id and v.status in ('approved','partially_paid','paid')
  and not (v.voucher_type='adjustment' and v.related_voucher_id is not null)
where a.active and a.code in ('CASH-MAIN','BANK-MAIN','WALLET-MAIN')
group by d.department,a.id;
revoke all on public.department_balances from public,anon,authenticated;
grant select on public.department_balances to service_role;

create or replace function public.scope_department_voucher() returns trigger
language plpgsql set search_path=public as $$
declare
  actor_department text;
  available numeric;
begin
  if new.coach_id is not null then
    select department into new.department from staff where id=new.coach_id;
  elsif new.related_voucher_id is not null then
    select department into new.department from financial_vouchers where id=new.related_voucher_id;
  end if;
  select s.department into actor_department from profiles p join staff s on p.staff_id=s.id
    where p.id=new.created_by and p.active and s.supervises and p.role='coach';
  if actor_department is null then return new; end if;
  if new.department is distinct from actor_department and
     (new.coach_id is not null or new.related_voucher_id is not null) then
    raise exception 'Department mismatch';
  end if;
  new.department:=actor_department;
  if new.source_account_id is not null then
    perform id from finance_accounts where id=new.source_account_id for update;
    select balance into available from department_balances
      where department=actor_department and id=new.source_account_id;
    if available is null or available<new.amount then raise exception 'Insufficient account balance'; end if;
  end if;
  return new;
end $$;
drop trigger if exists scope_department_voucher on public.financial_vouchers;
create trigger scope_department_voucher before insert on public.financial_vouchers
  for each row execute function public.scope_department_voucher();
notify pgrst,'reload schema';
commit;