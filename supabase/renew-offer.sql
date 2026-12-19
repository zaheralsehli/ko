begin;
alter table members add column if not exists discount_percent numeric(5,2) not null default 0 check(discount_percent between 0 and 100);
alter table invoices add column if not exists discount_percent numeric(5,2) check(discount_percent between 0 and 100);
alter table invoices drop constraint if exists invoices_total_check;
alter table invoices add constraint invoices_total_check check(total>0 or
 (total=0 and status='paid' and discount_amount>0 and nullif(trim(discount_reason),'') is not null));

create or replace function ko_renew_offer(p_member_id uuid,p_course_id uuid,p_end_date date,p_amount numeric,p_paid boolean,p_method text,
 p_idempotency_key text,p_discount numeric,p_reason text,p_actor uuid,p_months int,p_percent numeric,p_remember boolean)
returns jsonb language plpgsql security definer set search_path=public as $$
declare res jsonb; sid uuid; iid uuid; req jsonb; prior membership_renewal_requests%rowtype;
 c courses%rowtype; gross numeric; today date:=(now() at time zone 'Asia/Damascus')::date;
begin
 if p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) or p_discount is null or p_discount<0 or p_discount>p_amount
 or p_discount<>round(p_discount,2) or p_months is null or p_months not in(0,1,2,3,6,12) or nullif(p_idempotency_key,'') is null
 or (p_percent is not null and (p_percent not between 0 and 100 or round(p_percent,2)<>p_percent or round(p_amount*p_percent/100,2)<>p_discount
 or (p_percent<100 and p_discount=p_amount))) then raise exception 'Invalid discount'; end if;
 perform 1 from members where id=p_member_id for update;
 if not exists(select from profiles p left join staff a on p.staff_id=a.id join members m on m.id=p_member_id
    left join staff b on m.assigned_coach_id=b.id join courses t on t.id=p_course_id
    where p.active and p.id=p_actor and (p.role='admin' or (p.role='coach' and a.supervises and a.department=b.department and t.coach_id=b.id)))
 then raise exception 'Denied'; end if;
 if p_discount<p_amount then
   res:=ko_renew(p_member_id,p_course_id,p_end_date,p_amount,p_paid,p_method,p_idempotency_key,p_discount,p_reason,p_actor,p_months);
   iid:=(res->>'invoice_id')::uuid;
   if (res->>'idempotent')::boolean then
     if exists(select from invoices where id=iid and discount_percent is distinct from p_percent) then raise exception 'Renewal key already used'; end if;
     return res;
   end if;
 else
   if nullif(trim(p_reason),'') is null then raise exception 'Discount reason required'; end if;
   req:=jsonb_build_array('waived',p_member_id,p_course_id,p_end_date,p_amount,p_months,p_reason,p_actor,p_percent,p_remember);
   perform pg_advisory_xact_lock(hashtextextended('membership-renewal:'||p_idempotency_key,0));
   select * into prior from membership_renewal_requests where request_key=p_idempotency_key;
   if found then
     if prior.request_data<>req then raise exception 'Renewal key already used'; end if;
     return prior.renewal||jsonb_build_object('idempotent',true);
   end if;
   if p_end_date is null or p_end_date<today then raise exception 'Invalid renewal values';end if;
   select * into c from courses where id=p_course_id and status='نشط' for share;
   if not found then raise exception 'Course must be active';end if;
   gross:=greatest(c.monthly_price*p_months,p_amount);
   insert into subscriptions(member_id,course_id,start_date,end_date,status,amount)
    values(p_member_id,c.id,today,p_end_date,'نشط',0) returning id into sid;
   insert into invoices(member_id,subscription_id,course_id,title,total,status,due_date,discount_amount,discount_reason)
    values(p_member_id,sid,c.id,'إعفاء كامل',0,'paid',today,gross,p_reason) returning id into iid;
   update members set renewal_date=p_end_date,membership_status='نشط',assigned_coach_id=coalesce(assigned_coach_id,c.coach_id),
    plan_name=c.name,monthly_fee=0 where id=p_member_id;
   res:=jsonb_build_object('subscription_id',sid,'invoice_id',iid,'payment_id',null,'idempotent',false,'waived',true);
   insert into membership_renewal_requests values(p_idempotency_key,req,res);
   insert into audit_logs(actor_id,action,entity_type,entity_id,metadata) values(p_actor,'membership_discount','invoices',iid,
     jsonb_build_object('gross',gross,'discount',gross,'net',0,'reason',p_reason,'subscription_id',sid));
 end if;
 update invoices set discount_percent=p_percent where id=iid;
 if p_remember and p_percent is not null then
   update members set discount_percent=p_percent where id=p_member_id;
   insert into audit_logs(actor_id,action,entity_type,entity_id,metadata) values(p_actor,'member_discount','members',p_member_id,jsonb_build_object('percent',p_percent,'invoice',iid));
 end if;
 return res;
end $$;
revoke all on function ko_renew_offer from public,anon,authenticated;
grant execute on function ko_renew_offer to service_role;
notify pgrst,'reload schema';
commit;
