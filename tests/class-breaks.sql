-- Run only in pg_virtualenv via psql.
create role anon; create role authenticated; create role service_role;
create table profiles(id uuid primary key,active boolean default true,role text,staff_id uuid,member_id uuid);
create table staff(id uuid primary key,full_name text,department text,supervises boolean,employment_status text default 'نشط');
create table members(id uuid primary key,archived_at timestamptz,resume_on date);
create table courses(id uuid primary key,coach_id uuid,schedule text,status text default 'نشط');
create table subscriptions(member_id uuid,course_id uuid,start_date date,end_date date,status text default 'نشط');
\ir ../supabase/class-breaks.sql
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); sup uuid:=gen_random_uuid(); adm uuid:=gen_random_uuid();
 x uuid:=gen_random_uuid();y uuid:=gen_random_uuid(); z uuid:=gen_random_uuid(); u uuid:=gen_random_uuid();v uuid:=gen_random_uuid(); w uuid:=gen_random_uuid();
 d date:=date_trunc('week',(now() at time zone 'Asia/Damascus'))::date+7; item uuid;
begin
 insert into staff values(a,'A','men',false),(b,'B','women',true),(sup,'S','men',true);
 insert into members(id) values(u),(v),(w);
 insert into profiles values(a,true,'coach',a,null),(b,true,'coach',b,null),(sup,true,'coach',sup,null),(adm,true,'admin',null,null),
 (u,true,'customer',null,u),(v,true,'customer',null,v),(w,true,'customer',null,w);
 insert into courses values(x,a,'سبت اثنين أربعاء من 17:00 إلى 18:00'),(y,a,'سبت اثنين أربعاء من 18:00 إلى 19:00'),(z,a,'السبت حتى الخميس · حسب موعد المشترك');
 insert into subscriptions values(u,x,d,d+2),(v,y,d,d+2),(w,z,d,d+2);
 perform ko_breaks(a,'publish',a,x,d);
 assert jsonb_array_length(ko_breaks(u,'list',null,null,null)->'items')=1;
 foreach item in array array[v,w,b] loop
 assert jsonb_array_length(ko_breaks(item,'list',null,null,null)->'items')=0;
 end loop;
 begin perform ko_breaks(b,'publish',a,y,d);raise exception 'scope';exception when others then if sqlerrm<>'Invalid break' then raise;end if;end;
 begin perform ko_breaks(a,'publish',a,y,d+1);raise exception 'wrong day';exception when others then if sqlerrm<>'Invalid break' then raise;end if;end;
 begin perform ko_breaks(adm,'publish',a,null,d);raise exception 'duplicate';exception when others then if sqlerrm<>'Already posted' then raise;end if;end;
 item:=(ko_breaks(sup,'list',null,null,null)#>>'{items,0,id}')::uuid;
 perform ko_breaks(sup,'withdraw',item,null,null);
 perform ko_breaks(adm,'publish',a,null,d);
 foreach item in array array[u,v,w,sup,adm] loop
 assert jsonb_array_length(ko_breaks(item,'list',null,null,null)->'items')=1;
 end loop;
 update members set resume_on=d+1 where id=u;
 update subscriptions set end_date=d-1 where member_id=v;
 foreach item in array array[u,v] loop
 assert jsonb_array_length(ko_breaks(item,'list',null,null,null)->'items')=0;
 end loop;
end $$;
select 'PASS';

