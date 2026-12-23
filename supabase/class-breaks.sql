begin;
create table public.ko_class_breaks (
 id uuid primary key default gen_random_uuid(), coach uuid not null references staff(id),
 course uuid references courses(id), day date not null,
 author uuid not null references profiles(id), created_at timestamptz not null default now(),
 withdrawn_by uuid references profiles(id), withdrawn_at timestamptz
);
alter table ko_class_breaks enable row level security;
revoke all on ko_class_breaks from public,anon,authenticated;
create unique index ko_one_break on ko_class_breaks(day,coach,course) nulls not distinct where withdrawn_at is null;

-- Expand the Arabic weekly schedules used in KO. Unknown days never broadcast.
create function ko_weekdays(schedule text) returns int[] language sql immutable as $$
 with t as (select translate(split_part(schedule,'من ',1),'أإآ','ااا') label)
 select case when label like '%السبت حتى الخميس%' then array[6,0,1,2,3,4]
 when label like '%الاحد حتى الخميس%' then array[0,1,2,3,4]
 else array(select i from generate_series(0,6) i where strpos(label,(array['احد','اثنين','ثلاثاء','اربعاء','خميس','جمعة','سبت'])[i+1])>0) end from t
$$;
create function ko_breaks(p_actor uuid, op text, target uuid, slot uuid, on_day date)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 today date:=(now() at time zone 'Asia/Damascus')::date;
 who profiles%rowtype; person staff%rowtype; allowed uuid[]; options jsonb; items jsonb;
begin
 select * into strict who from profiles where id=p_actor and active;
 if who.role='coach' then
  select * into strict person from staff where id=who.staff_id and employment_status='نشط';
 end if;
 select array_agg(id) into allowed from staff where employment_status='نشط' and
 (who.role='admin' or (who.role='coach' and (id=person.id or (person.supervises and department=person.department))));
 if op='withdraw' then
  update ko_class_breaks set withdrawn_at=now(),withdrawn_by=p_actor
   where id=target and coach=any(allowed) and day>=today and withdrawn_at is null;
  if not found then raise exception 'Invalid break';end if;
 elsif op='publish' then
  if on_day is null or on_day not between today and today+365 or not exists(
   select from courses c where c.coach_id=target and target=any(allowed) and c.status='نشط'
   and (slot is null or (c.id=slot and c.schedule ~ '[0-9]+:[0-9]+'))
   and extract(dow from on_day)::int=any(ko_weekdays(c.schedule))
  ) then raise exception 'Invalid break';end if;
  perform pg_advisory_xact_lock(hashtext(target::text),on_day-date '2000-01-01');
  if exists(select from ko_class_breaks b where b.coach=target and b.day=on_day and b.withdrawn_at is null
      and (slot is null or course is null or course=slot)) then raise exception 'Already posted'; end if;
  insert into ko_class_breaks(coach,course,day,author) values(target,slot,on_day,p_actor);
 elsif op is distinct from 'list' then raise exception 'Invalid break';end if;
 select jsonb_agg(jsonb_build_object('coach',s.id,'name',s.full_name,'course',c.id,
 'schedule',c.schedule,'days',ko_weekdays(c.schedule)) order by s.full_name,c.schedule)
 into options from courses c join staff s on s.id=c.coach_id where s.id=any(allowed) and c.status='نشط';
 select jsonb_agg(jsonb_build_object('id',b.id,'name',s.full_name,'day',b.day,'schedule',c.schedule) order by b.day,s.full_name)
 into items from ko_class_breaks b join staff s on s.id=b.coach left join courses c on c.id=b.course
 where b.withdrawn_at is null and b.day>=today and (b.coach=any(allowed) or
 (who.role='customer' and exists(
 select from subscriptions sub join courses cc on cc.id=sub.course_id join members m on m.id=sub.member_id
 where sub.member_id=who.member_id and m.archived_at is null and sub.status='نشط'
 and sub.start_date<=b.day and b.day<=sub.end_date and (m.resume_on is null or m.resume_on<=b.day) and cc.coach_id=b.coach and cc.status='نشط'
 and (b.course is null or b.course=cc.id)
 and extract(dow from b.day)::int=any(ko_weekdays(cc.schedule)))));
 return jsonb_build_object('today',today,'options',coalesce(options,'[]'),'items',coalesce(items,'[]'));
end $$;
revoke all on function ko_breaks(uuid,text,uuid,uuid,date) from public,anon,authenticated;
grant execute on function ko_breaks(uuid,text,uuid,uuid,date) to service_role;
notify pgrst,'reload schema';
commit;

