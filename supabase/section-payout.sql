begin;
-- Supervisor commissions retain their coach's department. Admin payouts stay in the office.
create or replace function public.track_cash_day() returns trigger language plpgsql security definer set search_path=public as $$
declare u text; cash uuid; bal numeric; dept text;
begin
 select id into cash from finance_accounts where code='CASH-MAIN' and id in (new.source_account_id,new.destination_account_id) for update;
 if not found or new.status not in ('approved','partially_paid','paid') then return new; end if;
 if new.category='coach_commission' then
   select s.department into dept from profiles p join staff s on p.staff_id=s.id
   where p.id=new.paid_by and p.role='coach' and p.active and s.supervises and s.employment_status='نشط';
   if dept is not null then
     if new.department is distinct from dept then raise exception 'Department mismatch';end if;
     new.created_by:=new.paid_by;
   else new.department:=null;end if;
 end if;
 u:=coalesce(new.department,'office');
 perform public.ensure_cash_day(u,new.created_by);
 if new.source_account_id=cash then
  select balance into strict bal from shift_balances where unit=u;
  if bal<new.amount then raise exception 'Insufficient unit cash'; end if;
 end if;
 return new;
end $$;

create or replace function public.ko_section_coaches(p_actor uuid) returns table(id uuid,full_name text,partner boolean,due numeric)
language sql stable security definer set search_path=public as $$
 select c.id,c.full_name::text,f.id is not null,
 case when f.id is not null then b.distribution_due else
   coalesce((select sum(e.accrued_amount-e.reversed_amount-e.paid_amount) from coach_commission_entries e where e.coach_id=c.id),0) end
 from profiles p join staff s on s.id=p.staff_id join staff c on c.department=s.department
 left join finance_partners f on f.staff_id=c.id and f.active
 left join finance_partner_balances b on b.id=f.id
 where p.id=p_actor and p.active and p.role='coach' and s.supervises and s.employment_status='نشط'
 and s.department in ('men','women') and not c.supervises and c.employment_status='نشط' and c.id<>s.id
 order by c.full_name;
$$;

create or replace function public.ko_section_payout(p_actor uuid,p_coach uuid,p_account uuid,p_amount numeric,p_kind text,p_week date,p_note text,p_key text)
returns uuid language plpgsql security definer set search_path=public as $$
declare dept text; linked uuid; k text; v financial_vouchers%rowtype; balance_due numeric; payout uuid;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Denied';end if;
 select s.department into dept from profiles p join staff s on p.staff_id=s.id join staff c on c.department=s.department
 where p.id=p_actor and p.active and p.role='coach' and s.supervises and s.employment_status='نشط'
 and s.department in ('men','women') and c.id=p_coach and not c.supervises and c.employment_status='نشط' and c.id<>s.id
 for share of p,s,c;
 if not found then raise exception 'Department mismatch';end if;
 if p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) or nullif(trim(p_key),'') is null or
 p_kind is null or p_kind not in ('commission','advance','share') then raise exception 'Invalid payout';end if;
 select id into linked from finance_partners where active and staff_id=p_coach for no key update;
 if (linked is null)<>(p_kind='commission') or (linked is not null and p_week is not null) then raise exception 'Invalid payout';end if;
 perform id from finance_accounts where id=p_account and active and code='CASH-MAIN' and kind='cashbox' for update;
 if not found then raise exception 'Department mismatch';end if;
 k:='section:'||p_actor||':'||p_key;
 if linked is null then
   if not exists(select from financial_vouchers where idempotency_key='coach-payout-'||k) then
    perform id from coach_commission_entries where coach_id=p_coach order by created_at,id for update;
    if p_amount>(select due from ko_section_coaches(p_actor) where id=p_coach) then raise exception 'Payout exceeds the coach payable balance'; end if;
   end if;
   if p_week is null then
     payout:=finance_create_coach_payout(p_coach,p_amount,p_account,'نقدي',p_note,k,p_actor);
   else
     payout:=ko_week_payout(p_week,p_coach,p_amount,p_account,'نقدي',p_note,k,p_actor);
   end if;
   if not exists(select from coach_payouts cp join financial_vouchers fv on cp.voucher_id=fv.id where cp.id=payout and fv.department=dept and fv.created_by=p_actor) then raise exception 'Department mismatch';end if;
   return payout;
 end if;
 select * into v from financial_vouchers where idempotency_key=k;
 if found then
   if (v.partner_id,v.amount,v.source_account_id,v.notes,v.title,v.department) is distinct from
     (linked,p_amount,p_account,p_note,case when p_kind='advance' then 'سلفة على حصة الشريك' else 'صرف حصة الشريك' end,dept) then
     raise exception 'Payout key already used for another request';
   end if;
   return v.id;
 end if;
 select distribution_due into strict balance_due from finance_partner_balances where id=linked;
 if p_kind='share' and p_amount>balance_due then raise exception 'Payout exceeds the coach payable balance';end if;
 insert into financial_vouchers(voucher_type,direction,status,amount,title,category,source_account_id,partner_id,
   idempotency_key,created_by,paid_by,paid_at,notes,payment_method,department)
 values('distribution','expense','paid',p_amount,case when p_kind='advance' then 'سلفة على حصة الشريك' else 'صرف حصة الشريك' end,
   'partner_distribution',p_account,linked,k,p_actor,p_actor,now(),p_note,'نقدي',dept) returning * into v;
 insert into partner_ledger_entries(partner_id,voucher_id,entry_type,direction,amount,reason)
 values(linked,v.id,'distribution_paid','debit_to_partner',p_amount,v.title);
 return v.id;
end $$;
revoke all on function ko_section_coaches,ko_section_payout from public,anon,authenticated;
grant execute on function ko_section_coaches,ko_section_payout to service_role;
create or replace function ko_edit_member(p_actor uuid,p_member uuid,p_old jsonb,p_phone text,p_whatsapp text,p_goals text,p_join date)
returns boolean language plpgsql security definer set search_path=public as $$
declare m members%rowtype;
begin
 select * into m from members where id=p_member for update;
 if not found or m.archived_at is not null or not ko_member_access(m.id,p_actor) then raise exception 'Denied';end if;
 if jsonb_build_object('phone',m.phone,'whatsapp',m.whatsapp,'goals',m.goals,'join_date',m.join_date) is distinct from p_old then raise exception 'Stale';end if;
 if p_join is null or p_join>(now() at time zone 'Asia/Damascus')::date or length(p_goals)>500 then raise exception 'Invalid data';end if;
 if coalesce(p_whatsapp,p_phone) is distinct from coalesce(nullif(trim(m.whatsapp),''),m.phone) then
   delete from ko_wa_consent where member_id=m.id;
 end if;
 update members set phone=p_phone,whatsapp=p_whatsapp,goals=p_goals,join_date=p_join where id=m.id;
 insert into audit_logs(actor_id,action,entity_type,entity_id,metadata) values(p_actor,'member_contact','members',m.id,
 jsonb_build_object('phone_changed',m.phone is distinct from p_phone,'whatsapp_changed',m.whatsapp is distinct from p_whatsapp,
 'goals_changed',m.goals is distinct from p_goals,'old_join',m.join_date,'new_join',p_join));
 return true;
end $$;
revoke all on function ko_edit_member from public,anon,authenticated;
grant execute on function ko_edit_member to service_role;
notify pgrst,'reload schema';
commit;
