begin;
set local request.jwt.claim.role='service_role';
set local request.jwt.claims='{"role":"service_role"}';
do $checks$
declare men uuid; women uuid; fd uuid; mm uuid; acct uuid; m uuid; c uuid; v uuid; old jsonb; first_day date;
 t date:=(now() at time zone 'Asia/Damascus')::date;
begin
 select p.id into strict men from profiles p join staff s on p.staff_id=s.id where staff_code='MIRZA';
 select p.id into strict women from profiles p join staff s on p.staff_id=s.id where staff_code='SAMIRA';
 select id into strict fd from ko_section_coaches(men) where partner;
 select id into strict mm from staff where staff_code='MARAM';
 select id into strict acct from finance_accounts where code='CASH-MAIN';
 assert (select count(*)=2 from ko_section_coaches(women) where not partner);
 assert (select count(*)=1 from ko_section_coaches(men));
 for c in select id from courses where course_code in ('FD','M9') loop
  insert into members(full_name,assigned_coach_id) select 'QA section',coach_id from courses where id=c returning id into m;
  if (select coach_id=fd from courses where id=c) then
    perform ko_period_renew(m,c,t,t+30,1600,true,'نقدي','sec-men',0,'',men,1,null,false,false);
  else
    perform ko_period_renew(m,c,t,t+30,850,true,'نقدي','sec-women',0,'',women,1,null,false,false);
    select jsonb_build_object('phone',phone,'whatsapp',whatsapp,'goals',goals,'join_date',join_date) into old from members where id=m;
    begin perform ko_edit_member(men,m,old,'0900000000',null,null,t);raise exception 'scope';exception when others then if sqlerrm<>'Denied' then raise;end if;end;
    perform ko_edit_member(women,m,old,'0900000000','0900000000','QA',t-3);
    assert exists(select from members where id=m and phone='0900000000' and join_date=t-3);
  end if;
 end loop;
 begin perform ko_section_payout(men,mm,acct,10,'commission',null,null,'x');raise exception 'scope';exception when others then if sqlerrm<>'Department mismatch' then raise;end if;end;
 begin perform ko_section_payout(women,fd,acct,10,'advance',null,null,'y');raise exception 'scope';exception when others then if sqlerrm<>'Department mismatch' then raise;end if;end;
 begin perform ko_section_payout(men,fd,acct,1650,'advance',null,null,'over');raise exception 'cash';exception when others then if sqlerrm not in ('Insufficient account balance','Insufficient unit cash') then raise;end if;end;
 v:=ko_section_payout(men,fd,acct,100,'advance',null,null,'a');
 assert v=ko_section_payout(men,fd,acct,100,'advance',null,null,'a');
 assert (select balance=1500 from shift_balances where unit='men');
 assert (select due=-100 from ko_section_coaches(men) where id=fd);
 first_day:=t-((extract(dow from t)::int+1)%7);
 v:=ko_section_payout(women,mm,acct,25,'commission',first_day,null,'b');
 assert v=ko_section_payout(women,mm,acct,25,'commission',first_day,null,'b');
 assert (select due=400 from ko_section_coaches(women) where id=mm);
 perform ko_section_payout(women,mm,acct,400,'commission',null,'QA','c');
 assert (select due=0 from ko_section_coaches(women) where id=mm);
 assert (select balance=425 from shift_balances where unit='women');
 assert (select balance=0 from shift_balances where unit='office');
 assert (select count(*)=2 from financial_vouchers where category='coach_commission' and created_by=women and department='women');
 begin perform ko_section_payout(women,mm,acct,1,'commission',null,null,'d');raise exception 'over';exception when others then if sqlerrm<>'Payout exceeds the coach payable balance' then raise;end if;end;
 update cash_days set closed_at=now(),closed_by=men,expected=1500,counted=1500 where unit='men';
 begin perform ko_section_payout(men,fd,acct,1,'advance',null,null,'e');raise exception 'closed';exception when others then if sqlerrm<>'Cashbox day is closed' then raise;end if;end;
 raise notice 'Department separation, balances, commission, advance, retries, closing and contact OK';
end $checks$;
rollback;
