begin;
alter table public.invoices add column if not exists discount_reason text;
create or replace function public.ko_renew(
 p_member_id uuid,p_course_id uuid,p_end_date date,p_amount numeric,p_paid boolean,p_method text,
 p_idempotency_key text,p_discount numeric,p_reason text,p_actor uuid,p_months int
) returns jsonb language plpgsql security definer set search_path=public as $$
declare result jsonb; inv invoices%rowtype; price numeric; gross numeric; net numeric; reduction numeric;
begin
 if p_amount is null or p_discount is null or p_discount<0 or p_discount>=p_amount or
    round(p_amount,2)<>p_amount or round(p_discount,2)<>p_discount or p_months not in (0,1,2,3,6,12) then
    raise exception 'Invalid discount'; end if;
 perform 1 from members where id=p_member_id for update;
 if not exists(select from profiles p left join staff a on p.staff_id=a.id join members m on m.id=p_member_id
    left join staff b on m.assigned_coach_id=b.id join courses c on c.id=p_course_id
    where p.active and p.id=p_actor and (p.role='admin' or (p.role='coach' and a.supervises and a.department=b.department and c.coach_id=b.id)))
 then raise exception 'Denied'; end if;
 select monthly_price into strict price from courses where id=p_course_id for share;
 gross:=greatest(price*p_months,p_amount);
 net:=p_amount-p_discount;
 reduction:=gross-net;
 if reduction>0 and nullif(trim(p_reason),'') is null then raise exception 'Discount reason required'; end if;
 result:=renew_membership(p_member_id,p_course_id,p_end_date,net,p_paid,p_method,p_idempotency_key);
 select * into strict inv from invoices where id=(result->>'invoice_id')::uuid;
 if (result->>'idempotent')::boolean then
   if inv.discount_amount<>reduction or (reduction>0 and inv.discount_reason is distinct from p_reason) then
     raise exception 'Renewal key already used'; end if;
 elsif reduction>0 then
   update invoices set discount_amount=reduction,discount_reason=p_reason where id=inv.id;
   insert into audit_logs(actor_id,action,entity_type,entity_id,metadata)
   values(p_actor,'membership_discount','invoices',inv.id,jsonb_build_object('gross',gross,'discount',reduction,'net',net,'reason',p_reason));
 end if;
 return result;
end $$;
revoke all on function public.ko_renew from public,anon,authenticated;
grant execute on function public.ko_renew to service_role;
notify pgrst,'reload schema';
commit;
