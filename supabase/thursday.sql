begin;
-- Salary accrual uses calendar days. Differences of cumulative rounded amounts
-- make adjacent slices add up to the exact payroll, including short months.
create or replace function public.ko_slice_payroll(a date,b date) returns numeric
language sql stable set search_path=public as $$
 with rates as (select salary_month m,(salary_month+interval '1 month')::date n,sum(amount) amt
 from monthly_payroll where salary_month between date_trunc('month',a::timestamp)::date and b group by 1)
 select coalesce(sum(round(amt*(least(n,b+1)-m)/(n-m),2)-round(amt*(greatest(a,m)-m)/(n-m),2)),0) from rates
$$;
revoke all on function public.ko_slice_payroll from public,anon,authenticated;

create or replace function public.ko_thursday(p_actor uuid,p_start date,p_month boolean)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare
 today date:=(now() at time zone 'Asia/Damascus')::date;
 lastday date; stopday date; privileged boolean; is_admin boolean; partner finance_partners%rowtype;
 x jsonb; rate numeric; payroll numeric; costs numeric; net numeric; earned numeric; paid numeric;
 men_cost numeric; closed boolean; approved boolean; overlaps_other boolean; logs jsonb;
 box numeric; till uuid; figures jsonb; settlement jsonb; men_in numeric; men_out numeric;
begin
 select p.role in ('admin','investor'),p.role='admin' into privileged,is_admin
 from profiles p left join staff s on s.id=p.staff_id where p.id=p_actor and p.active and
 (p.role in ('admin','investor') or (p.role='coach' and s.supervises and s.department='men' and s.employment_status='نشط'));
 if not found or coalesce(auth.role(),'')<>'service_role' then raise exception 'Denied';end if;
 if p_start is null or p_start>today or p_month is null or
 (p_month and extract(day from p_start)<>1) or (not p_month and extract(dow from p_start)<>6)
 then raise exception 'Invalid range';end if;
 lastday:=case when p_month then (p_start+interval '1 month')::date-1 else p_start+5 end;
 stopday:=least(today,lastday);
 select f.* into strict partner from finance_partners f join staff s on s.id=f.staff_id
 where f.active and s.staff_code='FAHD' and s.department='men';
 x:=finance_partner_distribution_preview(p_start,case when p_month then lastday else stopday end);
 select r.percentage into rate from partner_profit_rules r where r.active and r.partner_id=partner.id
 and r.effective_from<=p_start and (r.effective_to is null or r.effective_to>=stopday);
 costs:=(x->>'operating_expenses')::numeric-(select coalesce(sum(amount),0) from monthly_payroll where salary_month between p_start and stopday);
 payroll:=ko_slice_payroll(p_start,case when p_month then lastday else stopday end);
 net:=(x->>'gross_income')::numeric-(x->>'refunds')::numeric-(x->>'coach_commissions')::numeric-costs-payroll;
 earned:=round(greatest(net,0)*rate/100,2);
 select exists(select from finance_profit_periods where period_from=p_start and period_to=lastday),
 exists(select from finance_profit_periods where period_from<=lastday and period_to>=p_start and (period_from,period_to)<>(p_start,lastday))
 into approved,overlaps_other;
 select h.closed into closed from ko_month_events h where h.period=p_start order by h.id desc limit 1;
 if approved and p_month then
  select coalesce(sum(e.amount),0) into earned from partner_ledger_entries e join finance_profit_periods f on f.id=e.period_id
  where e.partner_id=partner.id and e.entry_type='profit_distribution' and f.period_from=p_start and f.period_to=lastday;
 end if;
 select coalesce(sum(e.amount),0),coalesce(jsonb_agg(jsonb_build_object('day',(e.occurred_at at time zone 'Asia/Damascus')::date,
   'number',v.voucher_number,'amount',e.amount) order by e.occurred_at desc),'[]'::jsonb)
 into paid,logs from partner_ledger_entries e left join financial_vouchers v on v.id=e.voucher_id
 where e.partner_id=partner.id and e.entry_type='distribution_paid' and e.direction='debit_to_partner'
 and (e.occurred_at at time zone 'Asia/Damascus')::date between p_start and stopday;
 select coalesce(sum(case when direction='income' then amount else 0 end),0),
 coalesce(sum(case when direction='expense' and voucher_type not in ('distribution','refund')
 and category not in ('partner_distribution','cash_withdrawal','salary','coach_commission') then amount else 0 end),0),
 coalesce(sum(case when direction='expense' and voucher_type not in ('distribution','refund') and category not in ('partner_distribution','cash_withdrawal','salary','coach_commission') then greatest(0,amount-coalesce((select sum(a.allocation_amount) from expense_responsibility_allocations a where a.voucher_id=financial_vouchers.id and a.settlement_method in ('deduct_distribution','partner_receivable')),0)) else 0 end),0)
 into men_in,men_out,men_cost from financial_vouchers where department='men' and status in ('approved','partially_paid','paid')
 and not (voucher_type='adjustment' and related_voucher_id is not null) and category not in ('cash_deposit','partner_capital')
 and (occurred_at at time zone 'Asia/Damascus')::date between p_start and stopday;
 select balance into box from shift_balances where unit='men';
 select id into till from finance_accounts where code='CASH-MAIN' and active;
 if privileged then
  figures:=jsonb_build_object('gross',x->'gross_income','refunds',x->'refunds','expenses',costs,'payroll',payroll,
    'commissions',x->'coach_commissions','net',net,'vault',(select balance from shift_balances where unit='office'));
 end if;
 if p_month then
  -- Attribute profit to its earning period even when approved in the following month.
  with ledger as (
   select e.partner_id,e.entry_type,coalesce(f.period_to,(e.occurred_at at time zone 'Asia/Damascus')::date) as entry_day,
    case when e.direction='credit_to_partner' then e.amount else -e.amount end value
   from partner_ledger_entries e left join finance_profit_periods f on f.id=e.period_id
   where e.entry_type in ('profit_distribution','distribution_paid','deduction')
  ), rows as (
   select f.id,f.name,coalesce(sum(l.value) filter(where l.entry_day<p_start),0) opening,
    coalesce(sum(l.value) filter(where l.entry_day>=p_start and l.entry_type='profit_distribution'),0) credit,
    -coalesce(sum(l.value) filter(where l.entry_day>=p_start and l.entry_type='distribution_paid'),0) draws,
    -coalesce(sum(l.value) filter(where l.entry_day>=p_start and l.entry_type='deduction'),0) cuts
   from finance_partners f left join ledger l on l.partner_id=f.id and l.entry_day<=lastday
   where f.active and (privileged or f.id=partner.id) group by f.id
  )
  select jsonb_agg(jsonb_build_object('name',r.name,'opening',r.opening,'paid',r.draws,'cuts',r.cuts,
    'share',case when approved or overlaps_other then r.credit else
    (select (j->>'entitlement')::numeric from jsonb_array_elements(x->'partners') j where j->>'partner_id'=r.id::text limit 1) end)
    order by r.name) into settlement from rows r;
 end if;
 return jsonb_build_object('start',p_start,'end',lastday,'through',stopday,'pct',rate,'earned',earned,'paid',paid,
 'impact',round(greatest(0,net+men_cost)*rate/100,2)-earned,'menIn',men_in,'menOut',men_out,'box',box,'figures',figures,'logs',logs,'settlement',settlement,
 'closed',coalesce(closed,false),'approved',approved,'overlap',overlaps_other,'admin',is_admin,
 'canPay',not privileged and not p_month and today between p_start and lastday,
 'coach',partner.staff_id,'cash',till,'balance',(select distribution_due from finance_partner_balances where id=partner.id));
end $$;
revoke all on function public.ko_thursday from public,anon,authenticated;
grant execute on function public.ko_thursday to service_role;

-- Approval books shares, never cash. Previously posted partner advances remain
-- debits, including any balance carried forward from older months.
create or replace function public.ko_settle_month(p_actor uuid,p_start date)
returns jsonb language plpgsql security definer set search_path=public as $$
declare finish date:=(p_start+interval '1 month')::date-1; h ko_month_events%rowtype; x jsonb;
begin
 if coalesce(auth.role(),'')<>'service_role' or not exists(select from profiles where id=p_actor and active and role='admin') then raise exception 'Denied';end if;
 if p_start is null or extract(day from p_start)<>1 or finish>=(now() at time zone 'Asia/Damascus')::date then raise exception 'Incomplete month';end if;
 lock table ko_month_events in share mode nowait;
 select * into h from ko_month_events where period=p_start order by id desc limit 1;
 if not found or not h.closed then raise exception 'Close first';end if;
 x:=finance_partner_distribution_preview(p_start,finish);
 if (h.snapshot-'net'-'partners') is distinct from (x-'partners') then raise exception 'Review required';end if;
 if (x->>'distributable_net_profit')::numeric<=0 then return jsonb_build_object('zero',true);end if;
 return finance_approve_partner_period(p_start,finish,p_actor);
end $$;
revoke all on function public.ko_settle_month from public,anon,authenticated;
grant execute on function public.ko_settle_month to service_role;
create or replace function public.ko_cash_carried(u text,d date) returns boolean
language plpgsql stable set search_path=public as $$
declare prev numeric; c cash_days%rowtype;
begin
 select counted into strict prev from cash_days where unit=u and business_day=d;
 for c in select * from cash_days where unit=u and business_day>d order by business_day loop
  if c.opening is distinct from prev or c.closed_at is null or c.counted is distinct from c.expected
    or c.counted is null or jsonb_array_length(c.counts)=0 then return false;end if;
  if c.received_at is not null or c.counted=0 then return true;end if;
  prev:=c.counted;
 end loop;
 return false;
end $$;
revoke all on function public.ko_cash_carried from public,anon,authenticated;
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
     (unit<>'office' and counted>0 and received_at is null and not ko_cash_carried(unit,business_day)))) then raise exception 'Cash pending'; end if;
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
notify pgrst,'reload schema';
commit;
