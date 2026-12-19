begin;
alter table invoices add column if not exists previously_paid boolean not null default false;
create or replace function ko_renew_settlement(p_member_id uuid,p_course_id uuid,p_start date,p_end_date date,p_amount numeric,p_paid boolean,p_method text,
 p_idempotency_key text,p_discount numeric,p_reason text,p_actor uuid,p_months int,p_percent numeric,p_remember boolean,p_confirm boolean,p_previous boolean)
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
 if p_previous is null or (p_previous and (p_paid or p_amount=p_discount)) then raise exception 'Invalid renewal values';end if;
 req:=jsonb_build_array('period',m.id,p_course_id,p_start,p_end_date,p_amount,p_paid,p_method,p_discount,p_reason,p_actor,p_months,p_percent,p_remember);
 if p_previous then req:=req||jsonb_build_array('previous');end if;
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
 settled:=p_previous or p_paid or net=0;
 insert into subscriptions(member_id,course_id,start_date,end_date,status,amount)
 values(m.id,c.id,p_start,p_end_date,case when settled then 'نشط' else 'بانتظار الدفع' end,net) returning id into sid;
 insert into invoices(member_id,subscription_id,course_id,title,total,status,due_date,discount_amount,discount_reason,discount_percent,previously_paid)
 values(m.id,sid,c.id,case when net=0 then 'إعفاء كامل' else 'اشتراك' end,net,case when settled then 'paid' else 'issued' end,today,cut,nullif(p_reason,''),p_percent,p_previous) returning id into iid;
 if p_paid and net>0 then
  insert into payments(member_id,subscription_id,invoice_id,amount,method,idempotency_key)
  values(m.id,sid,iid,net,p_method,p_idempotency_key) returning id into pid;
  insert into finance_movements(title,account_name,category,amount,direction,payment_method,source_type,source_id,idempotency_key)
  values('Membership renewal','Member subscriptions','subscriptions',net,'in',p_method,'payment',pid,p_idempotency_key) returning id into movement;
 end if;
 update members set assigned_coach_id=coalesce(assigned_coach_id,c.coach_id),
 discount_percent=case when p_remember and p_percent is not null then p_percent else discount_percent end where id=m.id;
 perform ko_refresh_period(m.id);
 result:=jsonb_build_object('subscription_id',sid,'invoice_id',iid,'payment_id',pid,'movement_id',movement,'previously_paid',p_previous,'waived',net=0,'idempotent',false);
 insert into membership_renewal_requests values(p_idempotency_key,req,result);
 insert into audit_logs(actor_id,action,entity_type,entity_id,metadata) values(p_actor,'renew_membership','members',m.id,
 result||jsonb_build_object('start',p_start,'end',p_end_date,'pending',pending,'saved_percent',case when p_remember then p_percent end));
 if cut>0 then insert into audit_logs(actor_id,action,entity_type,entity_id,metadata) values(p_actor,'membership_discount','invoices',iid,
 jsonb_build_object('gross',gross,'net',net,'discount',cut,'reason',p_reason));end if;
 return result;
end $$;

create or replace function ko_period_renew(p_member_id uuid,p_course_id uuid,p_start date,p_end_date date,p_amount numeric,p_paid boolean,p_method text,
 p_idempotency_key text,p_discount numeric,p_reason text,p_actor uuid,p_months int,p_percent numeric,p_remember boolean,p_confirm boolean)
returns jsonb language sql security definer set search_path=public as $$
 select ko_renew_settlement($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,false);
$$;
revoke all on function ko_renew_settlement from public,anon,authenticated;
grant execute on function ko_renew_settlement to service_role;
notify pgrst,'reload schema';
commit;
