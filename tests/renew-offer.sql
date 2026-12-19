-- Isolated demo clone only
begin;
set local request.jwt.claim.role='service_role';
set local request.jwt.claims='{"role":"service_role"}';
do $checks$
declare mid uuid; course courses%rowtype; a jsonb; b jsonb; k text:=gen_random_uuid()::text; actor uuid; finish date:=current_date+31;
begin
select * into strict course from courses where course_code='M9';
select p.id into strict actor from profiles p join staff s on p.staff_id=s.id where s.supervises and s.department='women' and p.active limit 1;
insert into members(full_name,member_code,assigned_coach_id,membership_status,monthly_fee,plan_name,training_schedule) values ('Test KO','QA-FREE',course.coach_id,'مبدئي',0,'test','test') returning id into mid;
a:=ko_renew_offer(mid,course.id,finish,850,true,'نقدي',k,850,'منحة',actor,1,100,true);
b:=ko_renew_offer(mid,course.id,finish,850,false,'نقدي',k,850,'منحة',actor,1,100,true);
assert (b->>'idempotent')::boolean;
assert exists(select from members where id=mid and discount_percent=100 and membership_status='نشط');
assert (select count(*) from subscriptions where member_id=mid and amount=0 and status='نشط')=1;
assert exists(select from invoices where member_id=mid and total=0 and discount_amount=850 and status='paid');
assert not exists(select from payments where member_id=mid);
assert not exists(select from financial_vouchers where member_id=mid);
perform record_qr_attendance(mid,actor);
begin perform ko_renew_offer(mid,course.id,finish+60,1700,true,'نقدي','bad',341,'خاص',actor,2,20,false);raise exception 'wrong percentage';exception when others then if sqlerrm<>'Invalid discount' then raise;end if;end;
a:=ko_renew_offer(mid,course.id,finish+60,1700,true,'نقدي','ok',340,'خاص',actor,2,20,true);
assert exists(select from payments where id=(a->>'payment_id')::uuid and amount=1360);
assert exists(select from coach_commission_entries where payment_id=(a->>'payment_id')::uuid and accrued_amount=680);
assert exists(select from members where id=mid and discount_percent=20);
raise notice 'waiver, QR, replay, 20 percent, commission and price checks passed';
end $checks$;
rollback;
