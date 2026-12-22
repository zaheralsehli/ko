begin;
-- One conversion per invoice, regardless of retries, devices or request keys.
create or replace function public.ko_collect_previous(
 p_invoice_id uuid, p_member_id uuid, p_amount numeric, p_method text, p_actor uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
 bill invoices%rowtype;
 result jsonb;
 pid uuid;
 fee numeric;
 pct numeric;
 unit_name text;
begin
 if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Service only'; end if;
 if p_method is null or p_method not in ('نقدي','تحويل بنكي','محفظة إلكترونية') then raise exception 'Invalid conversion'; end if;
 perform 1 from members where id=p_member_id and archived_at is null for update;
 if not found or not ko_member_access(p_member_id,p_actor) then raise exception 'Denied'; end if;
 select * into bill from invoices where id=p_invoice_id and member_id=p_member_id for update;
 if not found then raise exception 'Invoice not found'; end if;
 if bill.status is distinct from 'paid' or bill.previously_paid is not true or bill.total is distinct from p_amount
    or bill.total<=0 or coalesce(bill.refunded_amount,0)<>0 or bill.billing_coach_id is null
    or not exists(select from subscriptions where id=bill.subscription_id and member_id=p_member_id and status='نشط' and amount=bill.total)
 then raise exception 'Invalid conversion'; end if;
 select department into unit_name from staff where id=bill.billing_coach_id for share;
 if unit_name is null or not exists(
    select from profiles p left join staff s on s.id=p.staff_id where p.id=p_actor and p.active
    and (p.role='admin' or (s.supervises and s.department=unit_name and p.role='coach')))
 then raise exception 'Denied'; end if;
 if exists(select from payments where invoice_id=bill.id or subscription_id=bill.subscription_id)
    or exists(select from financial_vouchers where invoice_id=bill.id or subscription_id=bill.subscription_id)
 then raise exception 'Existing receipt'; end if;

 -- The intermediate state is private to this transaction. A closed day/month,
 -- invalid ledger posting or missing commission rolls back the whole change.
 update invoices set previously_paid=false,status='issued' where id=bill.id;
 result:=finance_record_invoice_payment(bill.id,p_member_id,bill.total,p_method,'previous:'||bill.id::text,p_actor);
 pid:=(result->>'payment_id')::uuid;
 select c.accrued_amount,c.percentage_snapshot into strict fee,pct
 from coach_commission_entries c join financial_vouchers v on v.id=c.voucher_id
 join payments p on p.id=c.payment_id
 where p.id=pid and p.invoice_id=bill.id and p.coach_id=bill.billing_coach_id
 and c.coach_id=bill.billing_coach_id and v.department=unit_name and v.payment_id=p.id
 and v.status='paid' and v.amount=bill.total and p.amount=bill.total;
 if not exists(select from invoices where id=bill.id and status='paid' and not previously_paid)
 then raise exception 'Incomplete receipt'; end if;
 insert into audit_logs(actor_id,action,entity_type,entity_id,metadata)
 values(p_actor,'collect_previous','invoices',bill.id,jsonb_build_object(
  'previously_paid',true,'payment_id',pid,'subscription_id',bill.subscription_id,
  'method',p_method,'amount',bill.total,'coach_id',bill.billing_coach_id,'commission',fee,'percentage',pct));
 return result||jsonb_build_object('commission',fee,'percentage',pct);
end $$;
revoke all on function public.ko_collect_previous(uuid,uuid,numeric,text,uuid) from public,anon,authenticated;
grant execute on function public.ko_collect_previous(uuid,uuid,numeric,text,uuid) to service_role;
notify pgrst,'reload schema';
commit;
