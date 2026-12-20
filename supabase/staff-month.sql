begin;
create or replace function ko_staff_month(p_actor uuid,p_month date,p_staff uuid default null)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare
 actor profiles%rowtype; own staff%rowtype; s staff%rowtype; pid uuid; kind text;
 first_day timestamptz:=p_month::timestamp at time zone 'Asia/Damascus';
 next_day timestamptz:=(p_month+interval '1 month') at time zone 'Asia/Damascus';
 last_day date:=least((p_month+interval '1 month')::date-1,(now() at time zone 'Asia/Damascus')::date);
 earned numeric; paid numeric; available numeric; pct numeric; estimated boolean; summary jsonb; lines jsonb;
 records jsonb:='{}'; box text; cash jsonb;
begin
 select * into actor from profiles where active and id=p_actor;
 if not found or actor.role not in ('admin','coach','investor') or p_month is null or extract(day from p_month)<>1 or last_day<p_month then raise exception 'Denied';end if;
 select * into own from staff where id=actor.staff_id and employment_status='نشط';
 box:=case when actor.role='admin' then 'office' when actor.role='coach' and own.supervises then own.department end;
 select jsonb_build_object('unit',box,'balance',b.balance,'id',a.id) into cash
 from shift_balances b join finance_accounts a on a.code='CASH-MAIN' and a.active where b.unit=box;
 for s in select * from staff where (p_staff is null or id=p_staff) and
 (actor.role in ('admin','investor') or (employment_status='نشط' and (id=own.id or (own.supervises and department=own.department and not supervises)))) loop
  select id into pid from finance_partners where active and staff_id=s.id;
  pct:=null;estimated:=false;
  if pid is not null then
   kind:='partner';
   summary:=ko_partner_statement(s.id,p_month,last_day);
   pct:=(summary->>'percentage')::numeric;
   available:=(summary->>'balance')::numeric;
   paid:=(summary->>'total')::numeric;
   estimated:=not exists(select from finance_profit_periods where period_from<=last_day and period_to>=p_month);
   if estimated then earned:=coalesce((summary->>'estimate')::numeric,0);
   else
    select coalesce(sum(e.amount),0) into earned from partner_ledger_entries e join finance_profit_periods f on f.id=e.period_id
    where e.partner_id=pid and e.entry_type='profit_distribution' and f.period_to between p_month and last_day;
   end if;
   select jsonb_agg(jsonb_build_object('day',(e.occurred_at at time zone 'Asia/Damascus')::date,'amount',e.amount,'number',v.voucher_number,
     'title',case when e.reason='سلفة على حصة الشريك' then 'سلفة' else 'صرف أرباح' end) order by e.occurred_at desc) into lines
   from partner_ledger_entries e left join financial_vouchers v on v.id=e.voucher_id where e.partner_id=pid and e.entry_type='distribution_paid'
   and e.direction='debit_to_partner' and e.occurred_at>=first_day and e.occurred_at<next_day;
  elsif exists(select from salary_rates where employee=s.id) then
   kind:='salary';
   select amount,paid_total,remaining into earned,paid,available from monthly_payroll where employee=s.id and salary_month=p_month;
   select jsonb_agg(jsonb_build_object('day',(v.occurred_at at time zone 'Asia/Damascus')::date,'amount',v.amount,'number',v.voucher_number,'title','دفعة راتب') order by v.occurred_at desc) into lines
    from salary_payments p join financial_vouchers v on v.id=p.voucher where p.employee=s.id and p.salary_month=p_month and v.status in ('paid','approved');
  else
   kind:='commission';
   select coalesce(sum(accrued_amount-reversed_amount),0),coalesce(sum(paid_amount),0),case when min(percentage_snapshot)=max(percentage_snapshot) then max(percentage_snapshot) end
   into earned,paid,pct from coach_commission_entries where coach_id=s.id and created_at>=first_day and created_at<next_day;
   select coalesce(sum(accrued_amount-reversed_amount-paid_amount),0) into available from coach_commission_entries where coach_id=s.id;
   select jsonb_agg(jsonb_build_object('day',(p.paid_at at time zone 'Asia/Damascus')::date,'amount',x.allocated,'number',v.voucher_number,'title','تسديد عمولة الشهر') order by p.paid_at desc) into lines
   from (select a.payout_id,sum(a.amount) allocated from coach_payout_allocations a join coach_commission_entries c on c.id=a.commission_entry_id
    where c.coach_id=s.id and c.created_at>=first_day and c.created_at<next_day group by a.payout_id) x
   join coach_payouts p on p.id=x.payout_id left join financial_vouchers v on v.id=p.voucher_id;
  end if;
  records:=records||jsonb_build_object(s.id,jsonb_build_object('kind',kind,'percentage',pct,'estimated',estimated,'earned',coalesce(earned,0),
    'paid',coalesce(paid,0),'remaining',coalesce(earned-paid,0),'available',coalesce(available,0),'lines',coalesce(lines,'[]'::jsonb),
    'partnerId',case when actor.role='admin' then pid end,'canPay',coalesce(cash is not null and s.employment_status='نشط' and
    (actor.role='admin' or (kind='salary' and s.id=own.id) or (kind<>'salary' and not s.supervises)),false)));
 end loop;
 return jsonb_build_object('rows',records,'cash',cash);
end $$;
revoke all on function ko_staff_month from public,anon,authenticated;
grant execute on function ko_staff_month to service_role;
notify pgrst,'reload schema';
commit;
