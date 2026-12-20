begin;
set local request.jwt.claim.role='service_role';
set local request.jwt.claims='{"role":"service_role"}';
do $checks$
declare men uuid; women uuid; admin uuid; fd uuid; mm uuid; acct uuid; m uuid; c uuid; inv uuid; emp uuid;
 k uuid:=gen_random_uuid(); t date:=(now() at time zone 'Asia/Damascus')::date; mon date:=date_trunc('month',t)::date;
 a jsonb; b jsonb; initial numeric;
begin
 select p.id,s.id into strict men,emp from profiles p join staff s on p.staff_id=s.id where staff_code='MIRZA';
 select p.id into strict women from profiles p join staff s on p.staff_id=s.id where staff_code='SAMIRA';
 select id into strict admin from profiles where role='admin' and active;
 select id into strict fd from staff where staff_code='FAHD';
 select id into strict mm from staff where staff_code='MARAM';
 select id into strict acct from finance_accounts where code='CASH-MAIN';
 select id into strict inv from finance_partners where partner_type='investor' and active;
 assert ko_self_service(women)->>'investor' is null;
 assert (ko_self_service(men)->'investor'->>'id')::uuid=inv;
 a:=ko_add_course(men,fd,'QA FD',1000,20,'QA',array[5,6],'02:00','03:00');
 assert jsonb_array_length(a->'sessions')=2;
 perform ko_add_course(women,mm,'QA MM',850,20,'QA',array[5],'02:00','03:00');
 begin perform ko_add_course(women,fd,'QA',100,20,'QA',array[5],'04:00','05:00');raise exception 'scope';exception when others then if sqlerrm<>'Denied' then raise;end if;end;
 begin perform ko_add_course(men,fd,'QA',100,20,'QA',array[5],'02:30','04:00');raise exception 'overlap';exception when others then if sqlerrm<>'Overlap' then raise;end if;end;
 for c in select id from courses where course_code in ('FD','M9') loop
  insert into members(full_name,assigned_coach_id) select 'QA section',coach_id from courses where id=c returning id into m;
  if (select coach_id=fd from courses where id=c) then
    perform ko_period_renew(m,c,t,t+30,1600,true,'نقدي','sec-men',0,'',men,1,null,false,false);
  else
    perform ko_period_renew(m,c,t,t+30,850,true,'نقدي','sec-women',0,'',women,1,null,false,false);
  end if;
 end loop;
 update finance_accounts set opening_balance=20000 where id=acct;
 select sum(amount) into initial from monthly_payroll where salary_month=mon;
 a:=ko_section_payment(men,mon,null,150,k);
 assert a=ko_section_payment(men,mon,null,150,k);
 perform ko_section_payment(men,mon,null,50,gen_random_uuid());
 perform ko_section_payment(women,mon,null,250,gen_random_uuid());
 assert (select remaining=14800 and paid_total=200 and voucher is null from monthly_payroll where employee=emp and salary_month=mon);
 begin perform ko_section_payment(men,mon,null,14801,gen_random_uuid());raise exception 'limit';exception when others then if sqlerrm<>'Exceeds salary' then raise;end if;end;
 begin perform ko_section_payment(women,mon,null,610,gen_random_uuid());raise exception 'box';exception when others then if sqlerrm not in ('Insufficient account balance','Insufficient unit cash') then raise;end if;end;
 begin perform ko_section_payment(men,null,inv,1,gen_random_uuid());raise exception 'zero';exception when others then if sqlerrm<>'Payout exceeds partner balance' then raise;end if;end;
 insert into partner_ledger_entries(partner_id,entry_type,direction,amount,reason) values(inv,'profit_distribution','credit_to_partner',100,'test');
 begin perform ko_section_payment(women,null,inv,50,gen_random_uuid());raise exception 'scope';exception when others then if sqlerrm<>'Denied' then raise;end if;end;
 k:=gen_random_uuid();
 b:=ko_section_payment(men,null,inv,75,k);
 assert b=ko_section_payment(men,null,inv,75,k);
 assert (select distribution_due=25 from finance_partner_balances where id=inv);
 begin perform ko_section_payment(men,null,inv,26,gen_random_uuid());raise exception 'excess';exception when others then if sqlerrm<>'Payout exceeds partner balance' then raise;end if;end;
 assert (select balance=1325 from shift_balances where unit='men');
 assert (select balance=600 from shift_balances where unit='women');
 perform pay_salary(emp,mon,acct,admin);
 assert (select remaining=0 and paid_total=15000 and voucher is not null from monthly_payroll where employee=emp and salary_month=mon);
 assert (select sum(amount)=initial from monthly_payroll where salary_month=mon);
 raise notice 'Schedules, scope, installments, cash, investor balance, admin settlement and retry passed';
end $checks$;
rollback;
