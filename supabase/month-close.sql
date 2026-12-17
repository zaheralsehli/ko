begin;
create table if not exists public.ko_month_events (
 id bigint generated always as identity primary key,
 period date not null check (extract(day from period)=1),
 closed boolean not null, actor uuid not null references public.profiles(id),
 reason text not null, recorded_at timestamptz not null default clock_timestamp(),
 snapshot jsonb not null
);
create index if not exists ko_month_history on public.ko_month_events(period,id desc);
alter table public.ko_month_events enable row level security;
revoke all on public.ko_month_events from public,anon,authenticated,service_role;
grant select on public.ko_month_events to service_role;

create or replace function public.ko_month_change(p_period date,p_closed boolean,p_actor uuid,p_reason text,p_version bigint)
returns bigint language plpgsql security definer set search_path=public as $$
declare
 last_day date := (p_period+interval '1 month')::date-1;
 prior ko_month_events%rowtype;
 result bigint; summary jsonb;
begin
 if not exists(select from profiles where id=p_actor and role='admin' and active) then raise exception 'Denied'; end if;
 if p_period is null or p_period<date '2000-01-01' or extract(day from p_period)<>1 or
    last_day >= (now() at time zone 'Asia/Damascus')::date or p_closed is null then raise exception 'Incomplete month'; end if;
 if not p_closed and nullif(btrim(p_reason),'') is null then raise exception 'Reason required'; end if;
 -- Serialize close/reopen with affected writes; readers remain available.
 lock table ko_month_events,financial_vouchers,financial_transaction_lines,payments,invoices,
   finance_movements,coach_commission_entries,coach_payouts,coach_payout_allocations,partner_ledger_entries,
   salary_payments,salary_rates,cash_days,finance_cash_closings,expense_responsibility_allocations,
   voucher_expense_categories,sales,sale_items,partner_profit_rules in share row exclusive mode nowait;
 select * into prior from ko_month_events where period=p_period order by id desc limit 1;
 if coalesce(prior.id,0) is distinct from p_version or coalesce(prior.closed,false)=p_closed then raise exception 'Month changed'; end if;
 if p_closed then
  if exists(select from cash_days where business_day between p_period and last_day and
    (closed_at is null or counted is distinct from expected or jsonb_array_length(counts)=0 or
     (unit<>'office' and counted>0 and received_at is null))) then raise exception 'Cash pending'; end if;
  if exists(select from financial_vouchers where (occurred_at at time zone 'Asia/Damascus')::date between p_period and last_day
    and status in ('draft','pending_approval')) then raise exception 'Approval pending'; end if;
  summary:=finance_partner_distribution_preview(p_period,last_day);
  summary:=summary||jsonb_build_object('net',(summary->>'gross_income')::numeric-(summary->>'refunds')::numeric
    -(summary->>'operating_expenses')::numeric-(summary->>'coach_commissions')::numeric);
 else
  summary:=prior.snapshot;
 end if;
 insert into ko_month_events(period,closed,actor,reason,snapshot)
 values(p_period,p_closed,p_actor,coalesce(trim(p_reason),''),summary) returning id into result;
 return result;
end $$;
revoke all on function public.ko_month_change from public,anon,authenticated;
grant execute on function public.ko_month_change to service_role;

create or replace function public.ko_guard_month() returns trigger
language plpgsql security definer set search_path=public as $$
declare
 item jsonb; d date; until_day date; locked boolean;
begin
 -- A later collection or payout can settle a prior balance without revising accrued income.
 if tg_op='INSERT' and tg_table_name='salary_payments' then
   if exists(select from salary_rates r join financial_vouchers v on v.id=new.voucher
      where r.employee=new.employee and r.starts<=new.salary_month and v.amount=r.amount and v.category='salary'
      and (v.occurred_at at time zone 'Asia/Damascus')::date>=new.salary_month+interval '1 month') then return new; end if;
 end if;
 if tg_op='UPDATE' and tg_table_name='invoices' then
   if old.status='issued' and new.status='paid' and to_jsonb(old)-'status'=to_jsonb(new)-'status'
    and (select sum(amount) from payments where invoice_id=new.id)=new.total then return new; end if;
 end if;
 if tg_op='UPDATE' and tg_table_name='coach_commission_entries' then
   if new.paid_amount>old.paid_amount and to_jsonb(old)-'status'-'paid_amount'=to_jsonb(new)-'status'-'paid_amount'
    and (select sum(amount) from coach_payout_allocations where commission_entry_id=new.id)=new.paid_amount then return new; end if;
 end if;
 for item in select x from unnest(array[case when tg_op<>'INSERT' then to_jsonb(old) end,
                                 case when tg_op<>'DELETE' then to_jsonb(new) end]) x where x is not null loop
  until_day:=null;
  case tg_argv[0]
   when 'voucher' then select (occurred_at at time zone 'Asia/Damascus')::date into d from financial_vouchers where id=(item->>'voucher_id')::uuid;
   when 'sale' then select (sold_at at time zone 'Asia/Damascus')::date into d from sales where id=(item->>'sale_id')::uuid;
   when 'payout' then select (paid_at at time zone 'Asia/Damascus')::date into d from coach_payouts where id=(item->>'payout_id')::uuid;
   when 'salary' then d:=(item->>'starts')::date; until_day:='infinity'::date;
   when 'rule' then d:=(item->>'effective_from')::date; until_day:=coalesce((item->>'effective_to')::date,'infinity'::date);
   when 'date' then d:=(item->>tg_argv[1])::date;
   else d:=((item->>tg_argv[1])::timestamptz at time zone 'Asia/Damascus')::date;
  end case;
  if d is not null then
   select exists(select from (
    select distinct on (period) closed from ko_month_events
    where period>=date_trunc('month',d::timestamp)::date and period<=coalesce(until_day,d)
    order by period,id desc
   ) h where h.closed) into locked;
   if locked then raise exception 'Month closed'; end if;
  end if;
 end loop;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
do $install$
declare r record;
begin
 for r in select * from (values
 ('financial_vouchers','time','occurred_at'),('finance_movements','time','occurred_at'),
 ('payments','time','paid_at'),('invoices','time','issued_at'),('coach_commission_entries','time','created_at'),
 ('partner_ledger_entries','time','occurred_at'),('coach_payouts','time','paid_at'),
 ('cash_days','date','business_day'),('finance_cash_closings','date','closing_date'),
 ('salary_payments','date','salary_month'),('salary_rates','salary',''),('partner_profit_rules','rule',''),
 ('financial_transaction_lines','voucher',''),('expense_responsibility_allocations','voucher',''),
 ('voucher_expense_categories','voucher',''),('sales','time','sold_at'),('sale_items','sale',''),
 ('coach_payout_allocations','payout','')
 ) as config(tbl,kind,col) loop
  execute format('drop trigger if exists ko_month_guard on public.%I',r.tbl);
  execute format('create trigger ko_month_guard before insert or update or delete on public.%I for each row execute function public.ko_guard_month(%L,%L)',r.tbl,r.kind,r.col);
 end loop;
end $install$;
notify pgrst,'reload schema';
commit;
