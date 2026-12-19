begin;
alter table members add column if not exists archived_at timestamptz;
alter table profiles add column if not exists disabled_by_archive boolean not null default false;

create or replace function ko_member_access(mid uuid,actor uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select from profiles p left join staff a on a.id=p.staff_id join members m on m.id=mid
 left join staff b on b.id=m.assigned_coach_id where p.active and p.id=actor and
 (p.role='admin' or (p.role='coach' and a.employment_status='نشط' and a.supervises and a.department=b.department)));
$$;
create or replace function ko_refresh_period(mid uuid) returns void language plpgsql security definer set search_path=public as $$
declare s subscriptions%rowtype;
begin
 select * into s from subscriptions where member_id=mid and status in ('نشط','بانتظار الدفع') order by end_date desc,created_at desc,id limit 1;
 update members set renewal_date=s.end_date,membership_status=coalesce(s.status,'مبدئي'),monthly_fee=coalesce(s.amount,0),
 plan_name=coalesce((select name from courses where id=s.course_id),'لم يحدد بعد') where id=mid;
end $$;

create or replace function ko_period_renew(p_member_id uuid,p_course_id uuid,p_start date,p_end_date date,p_amount numeric,p_paid boolean,p_method text,
 p_idempotency_key text,p_discount numeric,p_reason text,p_actor uuid,p_months int,p_percent numeric,p_remember boolean,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path=public as $$
declare m members%rowtype; c courses%rowtype; sid uuid; iid uuid; pid uuid; movement uuid;
 net numeric; gross numeric; cut numeric; settled boolean; result jsonb; req jsonb; prior membership_renewal_requests%rowtype;
 today date:=(now() at time zone 'Asia/Damascus')::date; pending int;
begin
 select * into m from members where id=p_member_id for update;
 if not found or not ko_member_access(m.id,p_actor) then raise exception 'Denied'; end if;
 if m.archived_at is not null then raise exception 'Archived'; end if;
 if p_start is null or p_end_date is null or p_end_date<=p_start or p_paid is null or p_amount is null or p_amount<=0 or
 p_amount<>round(p_amount,2) or p_discount is null or p_discount<0 or p_discount>p_amount or p_discount<>round(p_discount,2)
 or p_months is null or p_months not in (0,1,2,3,6,12) or nullif(p_idempotency_key,'') is null then raise exception 'Invalid renewal values';end if;
 if p_percent is not null and (p_percent not between 0 and 100 or round(p_percent,2)<>p_percent or round(p_amount*p_percent/100,2)<>p_discount or
 (p_percent<100 and p_discount=p_amount)) then raise exception 'Invalid discount';end if;
 req:=jsonb_build_array('period',m.id,p_course_id,p_start,p_end_date,p_amount,p_paid,p_method,p_discount,p_reason,p_actor,p_months,p_percent,p_remember);
 perform pg_advisory_xact_lock(hashtextextended('membership-renewal:'||p_idempotency_key,0));
 select * into prior from membership_renewal_requests where request_key=p_idempotency_key;
 if found then
  if prior.request_data<>req then raise exception 'Renewal key already used';end if;
  return prior.renewal||jsonb_build_object('idempotent',true);
 end if;
 select * into c from courses where id=p_course_id and status='نشط' for share;
 if not found then raise exception 'Course must be active';end if;
 if m.assigned_coach_id is not null and m.assigned_coach_id is distinct from c.coach_id then raise exception 'Coach changed';end if;
 if m.resume_on>today then raise exception 'Membership frozen';end if;
 if exists(select from subscriptions where member_id=m.id and status in ('نشط','بانتظار الدفع') and start_date<p_end_date and end_date>p_start)
 then raise exception 'Overlap';end if;
 select count(*) into pending from invoices where member_id=m.id and status='issued';
 if pending>0 and not coalesce(p_confirm,false) then raise exception 'Pending bills';end if;
 gross:=greatest(c.monthly_price*p_months,p_amount);
 net:=p_amount-p_discount;
 cut:=gross-net;
 if cut>0 and nullif(trim(p_reason),'') is null then raise exception 'Discount reason required';end if;
 settled:=p_paid or net=0;
 insert into subscriptions(member_id,course_id,start_date,end_date,status,amount)
 values(m.id,c.id,p_start,p_end_date,case when settled then 'نشط' else 'بانتظار الدفع' end,net) returning id into sid;
 insert into invoices(member_id,subscription_id,course_id,title,total,status,due_date,discount_amount,discount_reason,discount_percent)
 values(m.id,sid,c.id,case when net=0 then 'إعفاء كامل' else 'اشتراك' end,net,case when settled then 'paid' else 'issued' end,today,cut,nullif(p_reason,''),p_percent) returning id into iid;
 if settled and net>0 then
  insert into payments(member_id,subscription_id,invoice_id,amount,method,idempotency_key)
  values(m.id,sid,iid,net,p_method,p_idempotency_key) returning id into pid;
  insert into finance_movements(title,account_name,category,amount,direction,payment_method,source_type,source_id,idempotency_key)
  values('Membership renewal','Member subscriptions','subscriptions',net,'in',p_method,'payment',pid,p_idempotency_key) returning id into movement;
 end if;
 update members set assigned_coach_id=coalesce(assigned_coach_id,c.coach_id),
 discount_percent=case when p_remember and p_percent is not null then p_percent else discount_percent end where id=m.id;
 perform ko_refresh_period(m.id);
 result:=jsonb_build_object('subscription_id',sid,'invoice_id',iid,'payment_id',pid,'movement_id',movement,'waived',net=0,'idempotent',false);
 insert into membership_renewal_requests values(p_idempotency_key,req,result);
 insert into audit_logs(actor_id,action,entity_type,entity_id,metadata) values(p_actor,'renew_membership','members',m.id,
 result||jsonb_build_object('start',p_start,'end',p_end_date,'pending',pending,'saved_percent',case when p_remember then p_percent end));
 if cut>0 then insert into audit_logs(actor_id,action,entity_type,entity_id,metadata) values(p_actor,'membership_discount','invoices',iid,
 jsonb_build_object('gross',gross,'net',net,'discount',cut,'reason',p_reason));end if;
 return result;
end $$;
create or replace function ko_member_action(p_member uuid,p_actor uuid,p_action text,p_reason text,p_sub uuid,p_invoice uuid,p_start date,p_end date,p_previous_start date,p_previous_end date,p_code text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare m members%rowtype; s subscriptions%rowtype; bill invoices%rowtype; today date:=(now() at time zone 'Asia/Damascus')::date;
begin
 select * into m from members where id=p_member for update;
 if not found or not ko_member_access(m.id,p_actor) then raise exception 'Denied';end if;
 if nullif(trim(p_reason),'') is null then raise exception 'Missing reason';end if;
 if p_action='restore' then
  if m.archived_at is null then raise exception 'Stale';end if;
  update members set archived_at=null where id=m.id;
  update profiles set active=true,disabled_by_archive=false where member_id=m.id and role='customer' and disabled_by_archive;
 elsif p_action='delete' then
  if not exists(select from profiles where id=p_actor and role='admin' and active) then raise exception 'Denied';end if;
  if p_code is distinct from coalesce(nullif(m.member_code,''),m.full_name) then raise exception 'Code';end if;
  if exists(select from invoices where member_id=m.id) or exists(select from payments where member_id=m.id)
   or exists(select from financial_vouchers where member_id=m.id) or exists(select from sales where customer_id=m.id)
   or exists(select from subscriptions where member_id=m.id and amount>0)
   or exists(select from online_lesson_enrollments where member_id=m.id)
   or exists(select from appointment_bookings where member_id=m.id)
   then raise exception 'Financial history';end if;
  if exists(select from person_photos where owner_type='member' and owner_id=m.id) then raise exception 'Photos';end if;
  delete from person_weights where owner_type='member' and owner_id=m.id;
  delete from championships where owner_type='member' and owner_id=m.id;
  delete from auth.users where id in (select id from profiles where member_id=m.id and role='customer');
  delete from members where id=m.id;
 elsif m.archived_at is not null then raise exception 'Archived';
 elsif p_action='archive' then
  update members set archived_at=now() where id=m.id;
  update profiles set active=false,disabled_by_archive=true where member_id=m.id and role='customer' and active;
 elsif p_action in ('dates','void') then
  if m.resume_on>today then raise exception 'Membership frozen';end if;
  if p_action='void' then
    select * into bill from invoices where member_id=m.id and id=p_invoice for update;
    if not found or bill.status<>'issued' or bill.subscription_id is null or exists(select from payments where invoice_id=bill.id)
     or exists(select from financial_vouchers where invoice_id=bill.id) then raise exception 'Paid';end if;
    p_sub:=bill.subscription_id;
  end if;
  select * into s from subscriptions where member_id=m.id and id=p_sub for update;
  if not found or s.status not in ('نشط','بانتظار الدفع') then raise exception 'Stale';end if;
  if p_action='void' then
   if s.status<>'بانتظار الدفع' or exists(select from payments where subscription_id=s.id)
     or exists(select from invoices where subscription_id=s.id and id<>bill.id and status<>'void') then raise exception 'Paid';end if;
   update invoices set status='void' where id=bill.id;
   update subscriptions set status='ملغى' where id=s.id;
  else
   if s.start_date is distinct from p_previous_start or s.end_date is distinct from p_previous_end then raise exception 'Stale';end if;
   if p_start is null or p_end is null or p_start>=p_end then raise exception 'Invalid dates';end if;
   if exists(select from subscriptions where member_id=m.id and id<>s.id and status in ('نشط','بانتظار الدفع') and start_date<p_end and end_date>p_start)
   then raise exception 'Overlap';end if;
   update subscriptions set start_date=p_start,end_date=p_end where id=s.id;
  end if;
  perform ko_refresh_period(m.id);
 else raise exception 'Invalid action';end if;
 insert into audit_logs(actor_id,action,entity_type,entity_id,metadata) values(p_actor,'member_'||p_action,'members',m.id,jsonb_build_object(
 'reason',p_reason,'code',m.member_code,'subscription',s.id,'invoice',bill.id,'old_start',s.start_date,'old_end',s.end_date,'start',p_start,'end',p_end));
 return jsonb_build_object('ok',true);
end $$;

create or replace function ko_archive_guard() returns trigger language plpgsql security definer set search_path=public as $$
begin
 perform id from members where id=new.member_id for share;
 if exists(select from members where id=new.member_id and archived_at is not null) then raise exception 'Archived';end if;
 return new;
end $$;
do $$ declare t text;
begin
 foreach t in array array['subscriptions','payments','attendance'] loop
  execute format('drop trigger if exists ko_archive_guard on %I',t);
  execute format('create trigger ko_archive_guard before insert on %I for each row execute function ko_archive_guard()',t);
 end loop;
end $$;
revoke all on function ko_member_access,ko_refresh_period,ko_member_action,ko_period_renew,ko_archive_guard from public,anon,authenticated;
grant execute on function ko_member_action,ko_period_renew to service_role;
create or replace function public.ko_wa_claim() returns jsonb language plpgsql set search_path=public as $$
declare today date:=(now() at time zone 'Asia/Damascus')::date; candidate record;
begin
 for candidate in
 with eligible as (
  select m.id,m.full_name,m.renewal_date,m.membership_status,m.resume_on,c.phone,c.granted_at
  from members m join ko_wa_consent c on m.archived_at is null and m.id=c.member_id and c.phone=coalesce(nullif(trim(m.whatsapp),''),m.phone)
 ), events as (
  select 'receipt:'||p.id as key,'receipt' as kind,e.phone,
    jsonb_build_array(e.full_name,p.invoice_number,to_char(p.paid_at at time zone 'Asia/Damascus','YYYY-MM-DD'),p.amount,p.method) as args
  from eligible e join payments p on p.member_id=e.id join invoices i on i.id=p.invoice_id and i.member_id=e.id
  where p.paid_at>=greatest(e.granted_at,now()-interval '24 hours') and p.paid_at<=now() and p.refunded_amount=0 and p.amount>0 and p.currency='SYP' and i.status<>'void'
  union all
  select 'renew:'||e.id||':'||e.renewal_date,'renew',e.phone,jsonb_build_array(e.full_name,e.renewal_date)
  from eligible e where e.membership_status='نشط' and coalesce(e.resume_on,today)<=today
    and e.renewal_date between today and today+3 and extract(hour from now() at time zone 'Asia/Damascus') between 10 and 18
 ) select * from events where not exists(select from ko_wa_dispatch d where d.event_key=events.key) order by key limit 1
 loop
   insert into ko_wa_dispatch(event_key) values(candidate.key) on conflict do nothing;
   if found then return to_jsonb(candidate);end if;
 end loop;
 return null;
end $$;
create or replace function public.ko_partner_advance(p_partner uuid,p_account uuid,p_amount numeric,p_key text,p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare voucher public.financial_vouchers%rowtype; request_key text := 'partner-advance:'||p_key;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Service only'; end if;
  if p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) or nullif(p_key,'') is null then raise exception 'Invalid payout'; end if;
  perform pg_advisory_xact_lock(hashtextextended(request_key,0));
  select * into voucher from public.financial_vouchers v where v.idempotency_key=request_key;
  if found then
    if (voucher.partner_id,voucher.source_account_id,voucher.amount) is distinct from (p_partner,p_account,p_amount) then
      raise exception 'Payout key already used for another request';
    end if;
    return to_jsonb(voucher);
  end if;
  perform id from public.finance_partners where id=p_partner and active for no key update;
  if not found then raise exception 'Partner is unavailable'; end if;
  if not exists(select from profiles where id=p_actor and role='admin' and active) then raise exception 'Denied';end if;
  perform id from public.finance_accounts where id=p_account and active and kind in ('cashbox','bank') for update;
  if not found then raise exception 'Account is unavailable'; end if;
  if exists(select from public.finance_accounts a join public.finance_account_balances b on b.id=a.id
    where a.id=p_account and not a.allow_negative and b.balance<p_amount) then raise exception 'Insufficient account balance'; end if;
  insert into public.financial_vouchers(voucher_type,direction,status,amount,title,category,source_account_id,
    partner_id,idempotency_key,created_by,paid_by,paid_at)
    values('distribution','expense','paid',p_amount,'سلفة على حصة الشريك','partner_distribution',p_account,
      p_partner,request_key,p_actor,p_actor,now()) returning * into voucher;
  insert into public.partner_ledger_entries(partner_id,voucher_id,entry_type,direction,amount,reason)
    values(p_partner,voucher.id,'distribution_paid','debit_to_partner',p_amount,'سلفة على حصة الشريك');
  return to_jsonb(voucher);
end $$;
revoke all on function ko_partner_advance from public,anon,authenticated;grant execute on function ko_partner_advance to service_role;
create or replace function ko_partner_statement(p_staff uuid,p_start date,p_end date)
returns jsonb language plpgsql security definer set search_path=public as $$
declare pid uuid; due numeric; share jsonb; covered boolean; draws jsonb; total numeric;
begin
 select id into pid from finance_partners where active and staff_id=p_staff;
 if pid is null then return null;end if;
 select distribution_due into due from finance_partner_balances where id=pid;
 select exists(select from finance_profit_periods where period_from<=p_end and period_to>=p_start) into covered;
 select item into share from jsonb_array_elements(finance_partner_distribution_preview(p_start,p_end)->'partners') item
 where item->>'partner_id'=pid::text;
 select coalesce(jsonb_agg(jsonb_build_object('amount',amount,'at',occurred_at) order by occurred_at desc),'[]'),coalesce(sum(amount),0)
 into draws,total from partner_ledger_entries where partner_id=pid and entry_type='distribution_paid' and direction='debit_to_partner'
 and (occurred_at at time zone 'Asia/Damascus')::date between p_start and p_end;
 return jsonb_build_object('percentage',share->'percentage','estimate',case when not covered then (share->>'entitlement')::numeric end,
 'balance',due,'draws',draws,'total',total);
end $$;
revoke all on function ko_partner_statement from public,anon,authenticated;
grant execute on function ko_partner_statement to service_role;
notify pgrst,'reload schema';
commit;
