begin;
create table public.cash_days (
 id uuid primary key default gen_random_uuid(),
 unit text not null check(unit in ('men','women','office')),
 business_day date not null,
 opened_at timestamptz not null default clock_timestamp(),
 opened_by uuid references public.profiles,
 opening numeric(14,2) not null,
 closed_at timestamptz, closed_by uuid references public.profiles,
 expected numeric(14,2), counted numeric(14,2) check(counted>=0), explanation text,
 received_at timestamptz, received_by uuid references public.profiles,
 unique(unit,business_day)
);
create unique index one_open_day on public.cash_days(unit) where closed_at is null;
alter table public.cash_days enable row level security;
revoke all on public.cash_days from public,anon,authenticated;
grant select on public.cash_days to service_role;

create or replace view public.department_balances as
select d.department,a.id,a.code,a.name,a.kind,a.currency,
  coalesce(sum(case when l.line_type='debit' then l.amount else -l.amount end)
    filter (where v.department=d.department),0) - case when a.code='CASH-MAIN' then
  coalesce((select sum(c.counted) from cash_days c where c.unit=d.department and c.received_at is not null),0)
  else 0 end balance
from public.finance_accounts a cross join (values ('men'),('women')) d(department)
left join public.financial_transaction_lines l on l.account_id=a.id
left join public.financial_vouchers v on v.id=l.voucher_id and v.status in ('approved','partially_paid','paid')
  and not (v.voucher_type='adjustment' and v.related_voucher_id is not null)
where a.active and a.code in ('CASH-MAIN','BANK-MAIN','WALLET-MAIN')
group by d.department,a.id;

create view public.shift_balances as
 select department as unit,balance from department_balances where code='CASH-MAIN'
 union all select 'office',balance-(select sum(balance) from department_balances where code='CASH-MAIN')
 from finance_account_balances where code='CASH-MAIN';
revoke all on public.shift_balances from public,anon,authenticated;
grant select on public.shift_balances to service_role;

create function public.ensure_cash_day(u text,actor uuid) returns void language plpgsql set search_path=public as $$
declare today date:=(clock_timestamp() at time zone 'Asia/Damascus')::date;
begin
 if exists(select from cash_days where unit=u and ((business_day=today and closed_at is not null) or (business_day<>today and closed_at is null))) then
  raise exception 'Cashbox day is closed';
 end if;
 insert into cash_days(unit,business_day,opened_by,opening)
 select u,today,actor,balance from shift_balances where unit=u on conflict(unit,business_day) do nothing;
end $$;
revoke all on function public.ensure_cash_day from public,anon,authenticated;

create function public.cash_day_action(p_unit text,p_action text,p_actor uuid,p_id uuid default null,p_count numeric default null,p_note text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 d cash_days%rowtype; bal numeric; today date; administrator boolean;
begin
 select role='admin' into administrator from profiles where id=p_actor and active;
 if not coalesce(administrator,false) and not exists(
  select from profiles p join staff s on p.staff_id=s.id where p.id=p_actor and p.active and p.role='coach'
  and s.supervises and s.department=p_unit and p_action in ('open','close')
 ) then raise exception 'Denied'; end if;
 perform id from finance_accounts where code='CASH-MAIN' for update;
 today:=(clock_timestamp() at time zone 'Asia/Damascus')::date;
 select balance into strict bal from shift_balances where unit=p_unit;
 if p_action='open' then
  if exists(select from cash_days where unit=p_unit and (business_day=today or closed_at is null)) then raise exception 'Existing day'; end if;
  insert into cash_days(unit,business_day,opened_by,opening) values(p_unit,today,p_actor,bal) returning * into d;
 elsif p_action='close' then
  select * into d from cash_days where id=p_id and unit=p_unit and closed_at is null for update;
  if not found or p_count is null or p_count<0 then raise exception 'Invalid day'; end if;
  if bal<>p_count and nullif(trim(p_note),'') is null then raise exception 'Explain difference'; end if;
  update cash_days set closed_at=clock_timestamp(),closed_by=p_actor,expected=bal,counted=p_count,explanation=p_note where id=d.id returning * into d;
 elsif p_action='receive' and p_unit<>'office' then
  select * into d from cash_days where id=p_id and unit=p_unit and closed_at is not null and received_at is null for update;
  if not found or d.counted<>d.expected or d.counted<=0 or bal<>d.counted
   or exists(select from cash_days where unit=p_unit and business_day>d.business_day)
   then raise exception 'Review required'; end if;
  perform public.ensure_cash_day('office',p_actor);
  update cash_days set received_at=clock_timestamp(),received_by=p_actor where id=d.id returning * into d;
 else raise exception 'Invalid day';
 end if;
 return to_jsonb(d);
end $$;
revoke all on function public.cash_day_action from public,anon,authenticated;
grant execute on function public.cash_day_action to service_role;

create function public.track_cash_day() returns trigger language plpgsql security definer set search_path=public as $$
declare u text; cash uuid; bal numeric;
begin
 select id into cash from finance_accounts where code='CASH-MAIN' and id in (new.source_account_id,new.destination_account_id) for update;
 if not found or new.status not in ('approved','partially_paid','paid') then return new; end if;
 if new.category='coach_commission' then new.department:=null; end if;
 u:=coalesce(new.department,'office');
 perform public.ensure_cash_day(u,new.created_by);
 if new.source_account_id=cash then
  select balance into strict bal from shift_balances where unit=u;
  if bal<new.amount then raise exception 'Insufficient unit cash'; end if;
 end if;
 return new;
end $$;
create trigger zz_cash_day before insert on public.financial_vouchers for each row execute function public.track_cash_day();

create table public.salary_rates (
 employee uuid primary key references staff(id), starts date not null, amount numeric(14,2) not null check(amount>0)
);
insert into salary_rates select id,date '2026-12-01',monthly_amount from staff where supervises and monthly_amount>0;
create table public.salary_payments (
 employee uuid not null references staff(id), salary_month date not null,
 voucher uuid not null unique references financial_vouchers(id), primary key(employee,salary_month)
);
alter table public.salary_rates enable row level security;
alter table public.salary_payments enable row level security;
revoke all on public.salary_rates,public.salary_payments from public,anon,authenticated;
create view public.monthly_payroll as
with months as (
 select employee,generate_series(starts::timestamp,date_trunc('month',now() at time zone 'Asia/Damascus'),interval '1 month')::date salary_month from salary_rates
 union select employee,salary_month from salary_payments
)
select m.employee,m.salary_month,s.full_name,coalesce(v.amount,r.amount) amount,v.id voucher,v.voucher_number,v.occurred_at
from months m join salary_rates r using(employee) join staff s on s.id=m.employee
left join salary_payments p using(employee,salary_month) left join financial_vouchers v on p.voucher=v.id and v.status in ('approved','paid');
revoke all on public.monthly_payroll from public,anon,authenticated;
grant select on public.monthly_payroll to service_role;
create function public.pay_salary(p_employee uuid,p_month date,p_account uuid,p_actor uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r record; v jsonb;
begin
 if not exists(select from profiles where id=p_actor and active and role='admin') then raise exception 'Denied'; end if;
 perform pg_advisory_xact_lock(hashtextextended('finance-profit-periods',0));
 select full_name,amount,starts into strict r from salary_rates join staff on employee=id where employee=p_employee;
 if extract(day from p_month)<>1 or p_month>(now() at time zone 'Asia/Damascus')::date or
 not exists(select from finance_accounts where id=p_account and active and code in ('CASH-MAIN','BANK-MAIN','WALLET-MAIN')) then raise exception 'Invalid salary'; end if;
 if exists(select from salary_payments where employee=p_employee and salary_month=p_month) then raise exception 'Already paid'; end if;
 if p_month<r.starts and exists(select from finance_profit_periods where p_month between period_from and period_to) then raise exception 'Approved period'; end if;
 v:=finance_create_manual_voucher(jsonb_build_object('direction','expense','category','salary','amount',r.amount,
 'source_account_id',p_account,'title','راتب شهر '||to_char(p_month,'MM/YYYY')||' • '||r.full_name,
 'reason','راتب شهري','notes',to_char(p_month,'YYYY-MM')),'salary:'||p_employee||':'||p_month,p_actor);
 insert into salary_payments values(p_employee,p_month,(v->>'id')::uuid);
 return v;
end $$;
revoke all on function public.pay_salary from public,anon,authenticated;
grant execute on function public.pay_salary to service_role;
create or replace function public.finance_partner_distribution_preview(p_start date, p_end date) returns jsonb language sql stable security definer set search_path = public as $$
  with totals as (
    select coalesce(sum(case when direction='income' and voucher_type not in ('refund','distribution')
      and category not in ('cash_deposit','partner_capital') then amount else 0 end),0) gross_income,
           coalesce(sum(case when voucher_type='refund' then amount else 0 end),0) refunds,
           coalesce(sum(case when direction='expense' and voucher_type not in ('refund','distribution') and category not in ('salary','coach_commission','partner_distribution','cash_withdrawal')
             then greatest(0,amount-coalesce((select sum(a.allocation_amount) from public.expense_responsibility_allocations a
               where a.voucher_id=v.id and a.settlement_method in ('deduct_distribution','partner_receivable')),0)) else 0 end),0) + (select coalesce(sum(amount),0) from monthly_payroll where salary_month between p_start and p_end) operating_expenses
    from public.financial_vouchers v where status in ('approved','partially_paid','paid')
      and not (voucher_type='adjustment' and related_voucher_id is not null)
      and (occurred_at at time zone 'Asia/Damascus')::date between p_start and p_end
  ), commissions as (select coalesce(sum(accrued_amount-reversed_amount),0) amount from public.coach_commission_entries where (created_at at time zone 'Asia/Damascus')::date between p_start and p_end),
  rules as (select r.partner_id,r.percentage,p.name from public.partner_profit_rules r join public.finance_partners p on p.id=r.partner_id where r.active and p.active and r.effective_from<=p_end and (r.effective_to is null or r.effective_to>=p_start))
  select jsonb_build_object('gross_income',t.gross_income,'refunds',t.refunds,'coach_commissions',c.amount,'operating_expenses',t.operating_expenses,'distributable_net_profit',greatest(t.gross_income-t.refunds-c.amount-t.operating_expenses,0),'partners',coalesce((select jsonb_agg(jsonb_build_object('partner_id',partner_id,'name',name,'percentage',percentage,'entitlement',round(greatest(t.gross_income-t.refunds-c.amount-t.operating_expenses,0)*percentage/100,2))) from rules),'[]'::jsonb)) from totals t cross join commissions c
$$;

notify pgrst,'reload schema';
commit;
