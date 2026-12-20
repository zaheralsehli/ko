begin;
-- Keep one salary accrual per month while allowing several distinct vouchers.
alter table salary_payments drop constraint salary_payments_pkey,
 add primary key(employee,salary_month,voucher), add column if not exists entitlement numeric(14,2);
create or replace view monthly_payroll as
with months as (
 select employee,generate_series(starts::timestamp,date_trunc('month',now() at time zone 'Asia/Damascus'),interval '1 month')::date salary_month from salary_rates
 union select employee,salary_month from salary_payments
), summary as (
 select p.employee,p.salary_month,max(coalesce(p.entitlement,v.amount)) total,sum(v.amount) paid,
 (array_agg(v.id order by v.occurred_at desc,v.id))[1] last_id
 from salary_payments p join financial_vouchers v on v.id=p.voucher and v.status in ('approved','paid')
 group by p.employee,p.salary_month
)
select m.employee,m.salary_month,s.full_name,coalesce(x.total,r.amount)::numeric(14,2) amount,
 case when x.paid>=coalesce(x.total,r.amount) then v.id end voucher,v.voucher_number,v.occurred_at,
 coalesce(x.paid,0) paid_total, greatest(0,coalesce(x.total,r.amount)-coalesce(x.paid,0)) remaining
from months m join salary_rates r using(employee) join staff s on s.id=m.employee
left join summary x on x.employee=m.employee and x.salary_month=m.salary_month left join financial_vouchers v on v.id=x.last_id;

create or replace function public.pay_salary(p_employee uuid,p_month date,p_account uuid,p_actor uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r record; due numeric; v jsonb;
begin
 if not exists(select from profiles where id=p_actor and active and role='admin') then raise exception 'Denied'; end if;
 perform pg_advisory_xact_lock(hashtextextended('finance-profit-periods',0));
 select full_name,amount,starts into strict r from salary_rates join staff on employee=id where employee=p_employee;
 if extract(day from p_month)<>1 or p_month>(now() at time zone 'Asia/Damascus')::date or
 not exists(select from finance_accounts where id=p_account and active and code in ('CASH-MAIN','BANK-MAIN','WALLET-MAIN')) then raise exception 'Invalid salary'; end if;
 select remaining into due from monthly_payroll where employee=p_employee and salary_month=p_month;
 due:=coalesce(due,r.amount);
 if due<=0 then raise exception 'Already paid'; end if;
 if p_month<r.starts and exists(select from finance_profit_periods where p_month between period_from and period_to) then raise exception 'Approved period'; end if;
 v:=finance_create_manual_voucher(jsonb_build_object('direction','expense','category','salary','amount',due,
 'source_account_id',p_account,'title','راتب شهر '||to_char(p_month,'MM/YYYY')||' • '||r.full_name,
 'reason','راتب شهري','notes',to_char(p_month,'YYYY-MM')),'salary:'||p_employee||':'||p_month,p_actor);
 insert into salary_payments(employee,salary_month,voucher,entitlement) values(p_employee,p_month,(v->>'id')::uuid,r.amount);
 return v;
end $$;
create or replace function ko_self_service(p_actor uuid) returns jsonb language plpgsql security definer set search_path=public as $$
declare emp uuid; code text; dept text; inv jsonb;
begin
 select s.id,s.staff_code,s.department into emp,code,dept from profiles p join staff s on s.id=p.staff_id
 where p.id=p_actor and p.active and p.role='coach' and s.supervises and s.employment_status='نشط'
 and ((s.staff_code='MIRZA' and s.department='men') or (s.staff_code='SAMIRA' and s.department='women'));
 if not found then raise exception 'Denied';end if;
 if code='MIRZA' then
   select jsonb_build_object('name',name,'id',id,'due',greatest(distribution_due,0)) into inv
   from finance_partner_balances where active and partner_type='investor'
   and (select count(*) from finance_partners where active and partner_type='investor')=1;
 end if;
 return jsonb_build_object('investor',inv,'department',dept,'cash',(select balance from shift_balances where unit=dept),
 'months',coalesce((select jsonb_agg(jsonb_build_object('month',salary_month,'total',amount,'paid',paid_total,'due',remaining)
 order by salary_month desc) from monthly_payroll where employee=emp),'[]'::jsonb));
end $$;

create or replace function ko_section_payment(p_actor uuid,p_month date,p_investor uuid,p_amount numeric,p_key uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare emp uuid; dept text; cash uuid; details jsonb; k text; v financial_vouchers%rowtype; salary record; result jsonb;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Denied'; end if;
 if (p_month is null)=(p_investor is null) or p_key is null or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) then raise exception 'Invalid';end if;
 perform pg_advisory_xact_lock(hashtextextended('finance-profit-periods',0));
 select s.id,s.department into emp,dept from profiles p join staff s on s.id=p.staff_id where p.id=p_actor for share of s,p;
 details:=ko_self_service(p_actor);
 k:='self:'||p_actor||':'||p_key;
 select id into strict cash from finance_accounts where active and code='CASH-MAIN';
 if p_investor is not null then
   if (details->'investor'->>'id')::uuid is distinct from p_investor then raise exception 'Denied';end if;
   result:=finance_pay_partner_distribution(p_investor,cash,p_amount,k,p_actor);
   if result->>'department' is distinct from dept then raise exception 'Denied';end if;
   return jsonb_build_object('voucher_number',result->>'voucher_number');
 end if;
 select * into v from financial_vouchers where idempotency_key=k;
 if found then
   if v.amount<>p_amount or not exists(select from salary_payments where voucher=v.id and employee=emp and salary_month=p_month) then raise exception 'Conflict';end if;
   return jsonb_build_object('voucher_number',v.voucher_number);
 end if;
 select * into salary from monthly_payroll where employee=emp and salary_month=p_month;
 if not found or p_amount>salary.remaining then raise exception 'Exceeds salary';end if;
 insert into financial_vouchers(voucher_type,direction,status,amount,title,category,source_account_id,department,
   created_by,paid_by,paid_at,idempotency_key,notes,payment_method)
 values('expense','expense','paid',p_amount,'دفعة راتب '||to_char(p_month,'MM/YYYY')||' • '||salary.full_name,'salary',cash,dept,
   p_actor,p_actor,now(),k,to_char(p_month,'YYYY-MM'),'نقدي') returning * into v;
 insert into salary_payments(employee,salary_month,voucher,entitlement) values(emp,p_month,v.id,salary.amount);
 return jsonb_build_object('voucher_number',v.voucher_number);
end $$;
revoke all on function ko_self_service,ko_section_payment from public,anon,authenticated;
grant execute on function ko_self_service,ko_section_payment to service_role;
create or replace function ko_add_course(p_actor uuid,p_coach uuid,p_name text,p_price numeric,p_capacity int,p_schedule text,p_days int[],p_start time,p_end time)
returns jsonb language plpgsql security definer set search_path=public as $$
declare c courses%rowtype; dept text; supervisor boolean; admin boolean;
begin
 select role='admin' into admin from profiles where active and id=p_actor for share;
 if not found then raise exception 'Denied';end if;
 select department,supervises into dept,supervisor from staff where id=p_coach and employment_status='نشط' for update;
 if not found then raise exception 'Denied';end if;
 if not admin and (supervisor or not exists(select from profiles p join staff s on s.id=p.staff_id
  where p.id=p_actor and p.role='coach' and s.supervises and s.department=dept and s.employment_status='نشط')) then raise exception 'Denied'; end if;
 if coalesce(cardinality(p_days),0)=0 or p_start is null or p_end is null or p_end<=p_start or
 exists(select from unnest(p_days) d where d not between 0 and 6) then raise exception 'Invalid';end if;
 if exists(select from course_sessions cs join courses cc on cc.id=cs.course_id where cs.coach_id=p_coach and cc.status='نشط'
 and cs.day_of_week=any(p_days) and cs.start_time<p_end and cs.end_time>p_start) then raise exception 'Overlap';end if;
 insert into courses(coach_id,name,schedule,monthly_price,capacity,status,course_code)
 values(p_coach,p_name,p_schedule,p_price,p_capacity,'نشط','KO-'||upper(left(gen_random_uuid()::text,8))) returning * into c;
 insert into course_sessions(course_id,coach_id,day_of_week,start_time,end_time)
 select distinct c.id,p_coach,d,p_start,p_end from unnest(p_days) d;
 insert into audit_logs(actor_id,action,entity_type,entity_id) values(p_actor,'create_course','courses',c.id);
 return to_jsonb(c)||jsonb_build_object('sessions',(select jsonb_agg(to_jsonb(cs)) from course_sessions cs where cs.course_id=c.id));
end $$;
revoke all on function ko_add_course from public,anon,authenticated;
grant execute on function ko_add_course to service_role;
notify pgrst,'reload schema';
commit;
