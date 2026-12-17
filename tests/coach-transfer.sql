-- Only on a disposable, isolated KO database with the configured club roster.
begin;
set local request.jwt.claim.role='service_role';
set local request.jwt.claims='{"role":"service_role"}';
do $test$
declare
 a courses%rowtype; b courses%rowtype; outside_course uuid; sup uuid; other uuid; admin_id uuid;
 mid uuid; bill uuid; next_bill uuid; sub uuid; token uuid:=gen_random_uuid(); tid uuid;
 finish date:=current_date+30; sale jsonb; original jsonb; old_commission jsonb; first_payment uuid;
begin
 select c.* into strict a from courses c join staff s on c.coach_id=s.id where s.department='women' and c.status='نشط' limit 1;
 select c.* into strict b from courses c join staff s on c.coach_id=s.id where s.department='women' and c.status='نشط' and c.coach_id<>a.coach_id limit 1;
 select c.id into strict outside_course from courses c join staff s on c.coach_id=s.id where s.department='men' limit 1;
 select p.id into strict sup from profiles p join staff s on s.id=p.staff_id where s.department='women' and s.supervises and p.active limit 1;
 select p.id into strict other from profiles p join staff s on s.id=p.staff_id where s.department='men' and s.supervises and p.active limit 1;
 select id into strict admin_id from profiles where active and role='admin' limit 1;
 insert into members(full_name,member_code,assigned_coach_id,membership_status,monthly_fee,plan_name,training_schedule)
 values('Test move','QA-MOVE',a.coach_id,'مبدئي',0,'test','test') returning id into mid;
 sale:=ko_renew(mid,a.id,finish,1000,false,'نقدي','move-1',0,'test',sup,0);
 bill:=(sale->>'invoice_id')::uuid;sub:=(sale->>'subscription_id')::uuid;
 perform finance_record_invoice_payment(bill,mid,400,'نقدي','part-one',sup);
 select id into strict first_payment from payments where invoice_id=bill;
 select to_jsonb(p) into original from payments p where id=first_payment;
 select to_jsonb(e) into strict old_commission from coach_commission_entries e where payment_id=first_payment;
 begin perform ko_transfer_coach(mid,a.coach_id,b.coach_id,b.id,other,'test',token);raise exception 'other section accepted'; exception when others then if sqlerrm<>'Denied' then raise;end if;end;
 begin perform ko_transfer_coach(mid,a.coach_id,(select coach_id from courses where id=outside_course),outside_course,admin_id,'test',token);raise exception 'mixed departments';exception when others then if sqlerrm<>'Denied' then raise;end if;end;
 begin perform ko_transfer_coach(mid,a.coach_id,a.coach_id,a.id,sup,'test',token);raise exception 'same coach';exception when others then if sqlerrm<>'Invalid target' then raise;end if;end;
 insert into members(full_name,member_code,assigned_coach_id,membership_status,monthly_fee,plan_name,training_schedule)
 values('Test capacity','QA-CAP',b.coach_id,'مبدئي',0,'test','test');
 update courses set capacity=1 where id=b.id;
 perform renew_membership((select id from members where member_code='QA-CAP'),b.id,finish,1000,false,'نقدي','cap-b');
 begin perform ko_transfer_coach(mid,a.coach_id,b.coach_id,b.id,sup,'full',token);raise exception 'full accepted';exception when others then if sqlerrm<>'Full' then raise;end if;end;
 update courses set capacity=b.capacity where id=b.id;
 tid:=ko_transfer_coach(mid,a.coach_id,b.coach_id,b.id,sup,'test',token);
 assert ko_transfer_coach(mid,a.coach_id,b.coach_id,b.id,sup,'test',token)=tid;
 assert (select count(*) from ko_coach_transfers where member_id=mid)=1;
 assert (select assigned_coach_id=b.coach_id and renewal_date=finish from members where id=mid);
 assert (select end_date=finish and course_id=b.id and amount=1000 from subscriptions where id=sub);
 assert (select count(*) from financial_vouchers where member_id=mid)=1;
 assert (select to_jsonb(p)=original from payments p where id=first_payment);
 assert (select to_jsonb(e)=old_commission from coach_commission_entries e where payment_id=first_payment);
 perform finance_record_invoice_payment(bill,mid,600,'نقدي','part-two',sup);
 assert (select count(*) from payments where invoice_id=bill and coach_id=a.coach_id and course_id=a.id)=2;
 assert (select count(*) from financial_vouchers where invoice_id=bill and coach_id=a.coach_id)=2;
 assert (select status='نشط' from subscriptions where id=sub);
 begin perform ko_renew(mid,a.id,finish+30,1000,true,'نقدي','bad-renew',0,'',admin_id,0);raise exception 'old renewal';exception when others then if sqlerrm<>'Coach changed' then raise;end if;end;
 sale:=ko_renew(mid,b.id,finish+30,1200,true,'نقدي','move-2',200,'test',sup,0);
 next_bill:=(sale->>'invoice_id')::uuid;
 assert (select coach_id=b.coach_id and amount=1000 from payments where invoice_id=next_bill);
 assert (select sum(accrued_amount) from coach_commission_entries e join payments p on e.payment_id=p.id where p.member_id=mid and e.coach_id=a.coach_id)=500;
 assert (select sum(accrued_amount) from coach_commission_entries e join payments p on e.payment_id=p.id where p.member_id=mid and e.coach_id=b.coach_id)=500;
 perform ko_freeze(mid,sup,current_date+6,'test','qa-move-freeze');
 begin perform ko_transfer_coach(mid,b.coach_id,a.coach_id,a.id,sup,'frozen',gen_random_uuid());raise exception 'frozen accepted';exception when others then if sqlerrm<>'Frozen' then raise;end if;end;
 perform ko_freeze(mid,sup,null,'','qa-move-return');
 perform ko_transfer_coach(mid,b.coach_id,a.coach_id,a.id,admin_id,'return',gen_random_uuid());
 assert (select count(*) from subscriptions where member_id=mid and course_id=a.id)=2;
 assert (select count(*) from payments where member_id=mid)=3;
end $test$;
rollback;
