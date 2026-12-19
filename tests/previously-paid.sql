begin;
set local request.jwt.claim.role='service_role';
set local request.jwt.claims='{"role":"service_role"}';
do $checks$
declare mid uuid; sup uuid; c uuid; r jsonb; prior jsonb; t date:=date '2026-12-01'; snapshot jsonb;
begin
 select p.id into strict sup from profiles p join staff s on s.id=p.staff_id where s.staff_code='SAMIRA';
 select id into strict c from courses where course_code='M9';
 insert into members(full_name,member_code,assigned_coach_id) select 'QA previous','QA-PAST',coach_id from courses where id=c returning id into mid;
 select jsonb_build_array((select count(*) from payments),(select count(*) from financial_vouchers),(select count(*) from coach_commission_entries),(select count(*) from finance_movements),(select count(*) from cash_days)) into snapshot;
 r:=ko_renew_settlement(mid,c,t,t+31,850,false,'نقدي','QA-PAST-1',170,'QA',sup,1,20,false,false,true);
 assert r->>'payment_id' is null and r->>'movement_id' is null and (r->>'previously_paid')::boolean;
 assert exists(select from invoices where member_id=mid and status='paid' and previously_paid and total=680);
 assert exists(select from subscriptions where member_id=mid and status='نشط' and start_date=t and end_date=t+31);
 assert exists(select from audit_logs where actor_id=sup and entity_id=mid and metadata->>'previously_paid'='true');
 prior:=ko_renew_settlement(mid,c,t,t+31,850,false,'نقدي','QA-PAST-1',170,'QA',sup,1,20,false,false,true);
 assert prior->>'idempotent'='true';
 begin perform ko_period_renew(mid,c,t,t+31,850,true,'نقدي','QA-PAST-2',0,'',sup,1,null,false,true);raise exception 'duplicate';exception when others then if sqlerrm<>'Overlap' then raise;end if;end;
 begin perform ko_renew_settlement(mid,c,t+31,t+62,850,true,'نقدي','QA-PAST-3',0,'',sup,1,null,false,false,true);raise exception 'dual payment';exception when others then if sqlerrm<>'Invalid renewal values' then raise;end if;end;
 assert snapshot=jsonb_build_array((select count(*) from payments),(select count(*) from financial_vouchers),(select count(*) from coach_commission_entries),(select count(*) from finance_movements),(select count(*) from cash_days));
 assert (select count(*)=1 from invoices where member_id=mid);
 raise notice 'Prior settlement: paid, discounted, audited, no cash, commission, vouchers, duplicates OK';
end $checks$;
rollback;
