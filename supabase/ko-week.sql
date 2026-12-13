create function public.ko_move_time(p_member uuid,p_sub uuid,p_old uuid,p_new uuid,p_actor uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare m members%rowtype; s subscriptions%rowtype; c courses%rowtype; today date:=(now() at time zone 'Asia/Damascus')::date;
begin
 select * into strict m from members where id=p_member for update;
 select * into strict s from subscriptions where member_id=p_member and id=p_sub for update;
 select * into strict c from courses where id=p_new and status='نشط' for update;
 if c.coach_id is null or c.coach_id is distinct from m.assigned_coach_id or
   not exists(select from courses where id=p_old and coach_id=c.coach_id) or
   not exists(select from profiles p left join staff a on p.staff_id=a.id join staff b on b.id=c.coach_id
     where p.id=p_actor and p.active and (p.role='admin' or (p.role='coach' and a.supervises and a.department=b.department)))
 then raise exception 'Denied'; end if;
 if s.course_id<>p_old or p_new=p_old or s.course_id is null or s.status not in ('نشط','بانتظار الدفع') or s.end_date<today then raise exception 'Stale'; end if;
 if exists(select from subscriptions where member_id=p_member and course_id=p_new and status in ('نشط','بانتظار الدفع') and end_date>=s.start_date and start_date<=s.end_date) then raise exception 'Duplicate'; end if;
 if (select count(*) from subscriptions where course_id=p_new and status in ('نشط','بانتظار الدفع') and end_date>=greatest(s.start_date,today) and start_date<=s.end_date)>=c.capacity then raise exception 'Full'; end if;
 update subscriptions set course_id=p_new where id=p_sub;
 if p_sub=(select id from subscriptions where member_id=p_member and status in ('نشط','بانتظار الدفع') order by end_date desc,created_at desc,id limit 1) then
   update members set training_schedule=c.schedule,plan_name=c.name where id=p_member;
 end if;
 insert into audit_logs(actor_id,action,entity_type,entity_id,metadata)
 values(p_actor,'change_time','subscriptions',p_sub,jsonb_build_object('from',p_old,'to',p_new,'member_id',p_member));
 return p_sub;
end $$;
revoke all on function public.ko_move_time from public,anon,authenticated;
grant execute on function public.ko_move_time to service_role;
create or replace function public.ko_week_payout(p_start date,
  p_coach_id uuid, p_amount numeric, p_source_account_id uuid, p_method text default 'cash', p_note text default null, p_idempotency_key text default null, p_actor_id uuid default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare payout_id uuid; voucher_id uuid; remaining numeric(14,2) := p_amount; entry record; allocation numeric(14,2);
  request_key text := 'coach-payout-'||coalesce(p_idempotency_key,gen_random_uuid()::text);
  existing public.financial_vouchers%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' and not coalesce(public.is_admin(),false) then raise exception 'Admin only'; end if;
  if p_start is null or extract(dow from p_start)<>6 or p_start>(now() at time zone 'Asia/Damascus')::date then raise exception 'Invalid week'; end if;
  p_note := 'أسبوع '||p_start||' — '||(p_start+6)||' '||coalesce(p_note,'');
  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be positive'; end if;
  if p_source_account_id is null then raise exception 'A source account is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(request_key,0));
  select v.* into existing from public.financial_vouchers v
    where v.category='coach_commission' and v.idempotency_key in (request_key,p_idempotency_key)
    order by (v.idempotency_key=request_key) desc limit 1;
  if found then
    if (existing.coach_id,existing.amount,existing.source_account_id,existing.payment_method,existing.notes)
      is distinct from (p_coach_id,p_amount,p_source_account_id,p_method,p_note) then
      raise exception 'Payout key already used for another request';
    end if;
    return (select p.id from public.coach_payouts p where p.voucher_id=existing.id);
  end if;
  perform id from public.finance_accounts where id=p_source_account_id and active and kind in ('cashbox','bank') for update;
  if not found then raise exception 'Account is unavailable'; end if;
  if exists(select 1 from public.finance_accounts where id=p_source_account_id and not allow_negative and (select balance from public.finance_account_balances where id=p_source_account_id) < p_amount) then raise exception 'Insufficient account balance'; end if;

  perform id from coach_commission_entries where coach_id=p_coach_id and (created_at at time zone 'Asia/Damascus')::date between p_start and p_start+6 order by created_at,id for update;
  if p_amount>(select coalesce(sum(accrued_amount-reversed_amount-paid_amount),0) from coach_commission_entries where coach_id=p_coach_id and (created_at at time zone 'Asia/Damascus')::date between p_start and p_start+6) then raise exception 'Payout exceeds the coach payable balance'; end if;
  insert into public.financial_vouchers(voucher_type,direction,status,amount,title,category,payment_method,source_account_id,coach_id,idempotency_key,notes,paid_by,paid_at)
    values('payment','expense','paid',p_amount,'Coach commission payout','coach_commission',p_method,p_source_account_id,p_coach_id,request_key,p_note,coalesce(p_actor_id,auth.uid()),now())
    returning id into voucher_id;
  insert into public.coach_payouts(staff_id,amount,method,paid_at,note,voucher_id) values(p_coach_id,p_amount,p_method,now(),p_note,voucher_id) returning id into payout_id;

  for entry in select id, accrued_amount, paid_amount, reversed_amount from public.coach_commission_entries
    where coach_id=p_coach_id and (created_at at time zone 'Asia/Damascus')::date between p_start and p_start+6 and accrued_amount > paid_amount + reversed_amount and status in ('accrued','partially_paid') order by created_at, id for update
  loop
    exit when remaining <= 0;
    allocation := least(remaining, entry.accrued_amount-entry.paid_amount-entry.reversed_amount);
    insert into public.coach_payout_allocations(payout_id,commission_entry_id,amount) values(payout_id,entry.id,allocation);
    update public.coach_commission_entries set paid_amount=paid_amount+allocation, status=case when paid_amount+allocation+reversed_amount >= accrued_amount then 'paid' else 'partially_paid' end where id=entry.id;
    remaining := remaining-allocation;
  end loop;
  if remaining > 0 then raise exception 'Payout exceeds the coach payable balance'; end if;
  insert into public.finance_audit_logs(voucher_id,actor_id,action,after_data) values(voucher_id,coalesce(p_actor_id,auth.uid()),'coach_payout',jsonb_build_object('payout_id',payout_id,'coach_id',p_coach_id,'amount',p_amount));
  return payout_id;
end $$;
revoke all on function public.ko_week_payout from public,anon,authenticated;
grant execute on function public.ko_week_payout to service_role;
notify pgrst,'reload schema';
