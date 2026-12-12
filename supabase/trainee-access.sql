-- Trainee accounts (simple username + PIN) and QR attendance at the door.
begin;

alter table public.members add column if not exists login_username text;
create unique index if not exists members_login_username_key on public.members (lower(login_username)) where login_username is not null;
-- Bump to invalidate a lost or shared QR card.
alter table public.members add column if not exists qr_version integer not null default 1;

-- A door check-in is not tied to one course session.
alter table public.attendance alter column course_id drop not null;
alter table public.attendance add column if not exists method text not null default 'manual';
do $$ begin
  if not exists (select from pg_constraint where conname = 'attendance_method_check') then
    alter table public.attendance add constraint attendance_method_check check (method in ('manual','qr'));
  end if;
end $$;
create unique index if not exists attendance_qr_day_unique
  on public.attendance (member_id, ((attended_at at time zone 'Asia/Damascus')::date)) where method = 'qr';
create index if not exists attendance_day_idx on public.attendance (((attended_at at time zone 'Asia/Damascus')::date), method);

create sequence if not exists public.trainee_username_seq start 1001;
create or replace function public.next_trainee_username() returns text
language plpgsql security definer set search_path = public as $$
declare candidate text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Service only'; end if;
  loop
    candidate := 'ko' || nextval('public.trainee_username_seq');
    exit when not exists (select from public.members where lower(login_username) = candidate);
  end loop;
  return candidate;
end $$;

-- One QR check-in per trainee per club day; the course is the trainee's active subscription, if any.
create or replace function public.record_qr_attendance(p_member uuid, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Asia/Damascus')::date;
  sub record; row_id uuid; existing record;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Service only'; end if;
  if not exists (select from public.profiles where id = p_actor and active and role in ('admin','coach')) then raise exception 'Denied'; end if;
  if not exists (select from public.members where id = p_member) then raise exception 'Unknown member'; end if;
  select id, attended_at into existing from public.attendance
    where member_id = p_member and method = 'qr' and (attended_at at time zone 'Asia/Damascus')::date = today;
  if found then return jsonb_build_object('id', existing.id, 'already', true, 'attended_at', existing.attended_at); end if;
  select s.course_id into sub from public.subscriptions s
    where s.member_id = p_member and s.status = 'نشط' and today between s.start_date and s.end_date
    order by s.end_date desc limit 1;
  insert into public.attendance(member_id, course_id, attended_at, status, recorded_by, method)
    values (p_member, sub.course_id, now(), 'حاضر', p_actor, 'qr')
    on conflict do nothing returning id into row_id;
  if row_id is null then
    select id, attended_at into existing from public.attendance
      where member_id = p_member and method = 'qr' and (attended_at at time zone 'Asia/Damascus')::date = today;
    return jsonb_build_object('id', existing.id, 'already', true, 'attended_at', existing.attended_at);
  end if;
  return jsonb_build_object('id', row_id, 'already', false, 'attended_at', now(), 'course_id', sub.course_id);
end $$;

revoke all on function public.next_trainee_username() from public, anon, authenticated;
revoke all on function public.record_qr_attendance(uuid, uuid) from public, anon, authenticated;
grant execute on function public.next_trainee_username() to service_role;
grant execute on function public.record_qr_attendance(uuid, uuid) to service_role;
grant usage on sequence public.trainee_username_seq to service_role;

notify pgrst, 'reload schema';
commit;
