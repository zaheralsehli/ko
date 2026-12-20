begin;
set local request.jwt.claim.role='service_role';
set local request.jwt.claims='{"role":"service_role"}';
do $checks$
declare men uuid; women uuid; fd uuid; mm uuid; acct uuid; m uuid; c uuid; mirza uuid; inv uuid; snap jsonb; mon date:=date_trunc('month',now() at time zone 'Asia/Damascus')::date;
 t date:=(now() at time zone 'Asia/Damascus')::date;
begin
 select p.id,s.id into strict men,mirza from profiles p join staff s on p.staff_id=s.id where staff_code='MIRZA';
 select p.id into strict women from profiles p join staff s on p.staff_id=s.id where staff_code='SAMIRA';
 select id into strict fd from staff where staff_code='FAHD';
 select id into strict mm from staff where staff_code='MARAM';
 select id into strict acct from finance_accounts where code='CASH-MAIN';
 for c in select id from courses where course_code in ('FD','M9') loop
  insert into members(full_name,assigned_coach_id) select 'QA section',coach_id from courses where id=c returning id into m;
  if (select coach_id=fd from courses where id=c) then
    perform ko_period_renew(m,c,t,t+30,1600,true,'نقدي','sec-men',0,'',men,1,null,false,false);
  else
    perform ko_period_renew(m,c,t,t+30,850,true,'نقدي','sec-women',0,'',women,1,null,false,false);
  end if;
 end loop;
 perform ko_section_payout(men,fd,acct,100,'advance',null,null,'a');
 perform ko_section_payout(women,mm,acct,25,'commission',null,null,'b');
 perform ko_section_payment(men,mon,null,150,gen_random_uuid());
 snap:=ko_staff_month(men,mon)->'rows';
 assert not (snap ? mm::text);
 assert (snap->mirza::text->>'remaining')::numeric=14850;
 assert (snap->fd::text->>'percentage')::numeric=45 and (snap->fd::text->>'paid')::numeric=100;
 assert (snap->fd::text->>'available')::numeric=-100;
 snap:=ko_staff_month(women,mon)->'rows';
 assert not (snap ? fd::text);
 assert (snap->mm::text->>'earned')::numeric=425 and (snap->mm::text->>'remaining')::numeric=400;
 assert jsonb_array_length(snap->mm::text->'lines')=1;
 assert (ko_staff_month(women,(mon-interval '1 month')::date)->'rows'->mm::text->>'paid')::numeric=0;
 raise notice 'Role filtering, partner advances, salary, commission allocation and month isolation OK';
end $checks$;
rollback;
