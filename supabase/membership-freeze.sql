begin;
alter table public.members add column if not exists resume_on date;
create table if not exists public.membership_freezes (
 id uuid primary key default gen_random_uuid(), member_id uuid not null references public.members on delete cascade,
 started date not null, resume_on date not null, reason text not null, actor uuid not null,
 subscription_ids uuid[] not null, request_key text unique not null, check(resume_on>=started)
);
alter table public.membership_freezes enable row level security;
revoke all on public.membership_freezes from public, anon, authenticated;
create index if not exists freeze_member_dates on public.membership_freezes(member_id,resume_on);
create or replace function public.ko_freeze(p_member uuid,p_actor uuid,p_resume date,p_reason text,p_key text)
returns date language plpgsql security definer set search_path=public as $$
declare
 m members%rowtype; f membership_freezes%rowtype;
 today date:=(now() at time zone 'Asia/Damascus')::date;
 delta integer; ids uuid[]; action_name text;
begin
 select * into strict m from members where id=p_member for update;
 if not exists(select from profiles p left join staff a on a.id=p.staff_id left join staff b on b.id=m.assigned_coach_id
   where p.id=p_actor and p.active and (p.role='admin' or (p.role='coach' and a.supervises and a.department=b.department)))
 then raise exception 'Denied'; end if;
 if exists(select from audit_logs where actor_id=p_actor and entity_id=p_member and action in ('freeze','resume') and metadata->>'key'=p_key) then return m.renewal_date; end if;
 if p_resume is not null then
   if m.resume_on>today or p_resume<=today or p_resume>date '9999-12-31' or nullif(trim(p_reason),'') is null then raise exception 'Invalid freeze'; end if;
   select array_agg(id) into ids from subscriptions where member_id=p_member and status='نشط' and today between start_date and end_date;
   if ids is null or not exists(select from subscriptions where id=any(ids) and end_date=m.renewal_date) then raise exception 'Inactive'; end if;
   delta:=p_resume-today;
   if m.renewal_date+delta>date '9999-12-31' then raise exception 'Invalid freeze'; end if;
   insert into membership_freezes(member_id,started,resume_on,reason,actor,subscription_ids,request_key)
   values(p_member,today,p_resume,p_reason,p_actor,ids,p_key);
   action_name:='freeze';
 else
   select * into strict f from membership_freezes where member_id=p_member and resume_on>today for update;
   ids:=f.subscription_ids; delta:=today-f.resume_on;
   update membership_freezes set resume_on=today where id=f.id;
   action_name:='resume';
 end if;
 update subscriptions set end_date=end_date+delta where id=any(ids) and member_id=p_member;
 update members set resume_on=p_resume,renewal_date=renewal_date+delta where id=p_member;
 insert into audit_logs(actor_id,action,entity_type,entity_id,metadata) values(p_actor,action_name,'members',p_member,
   jsonb_build_object('key',p_key,'resume_on',p_resume,'days_adjusted',delta,'reason',p_reason));
 return m.renewal_date+delta;
end $$;
revoke all on function public.ko_freeze from public,anon,authenticated;
grant execute on function public.ko_freeze to service_role;
create or replace function public.ko_check_freeze() returns trigger language plpgsql security definer set search_path=public as $$
declare d date:=(now() at time zone 'Asia/Damascus')::date;
begin
 perform 1 from members where id=new.member_id for update;
 if tg_table_name='attendance' then d:=(new.attended_at at time zone 'Asia/Damascus')::date; end if;
 if exists(select from membership_freezes where member_id=new.member_id and started<=d and resume_on>d)
 then raise exception 'Membership frozen'; end if;
 return new;
end $$;
drop trigger if exists block_frozen_attendance on public.attendance;
create trigger block_frozen_attendance before insert or update of attended_at,status,member_id on public.attendance for each row execute function public.ko_check_freeze();
drop trigger if exists block_frozen_renewal on public.subscriptions;
create trigger block_frozen_renewal before insert or update of course_id on public.subscriptions for each row execute function public.ko_check_freeze();
notify pgrst,'reload schema';
commit;
