begin;
create table public.ko_app_sessions (
  token_hash text primary key check (length(token_hash)=64),
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default (now()+interval '720 hours')
);
create index on public.ko_app_sessions(user_id);
create index on public.ko_app_sessions(expires_at);
alter table public.ko_app_sessions enable row level security;
revoke all on public.ko_app_sessions from public, anon, authenticated;
grant select,insert,delete on public.ko_app_sessions to service_role;

create function public.ko_session_user(p_hash text)
returns table(id uuid,email text) language sql stable security definer set search_path='' as $$
 select u.id,u.email::text from public.ko_app_sessions s join auth.users u on u.id=s.user_id
 where s.token_hash=p_hash and s.expires_at>now() and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=now())
$$;
revoke all on function public.ko_session_user(text) from public,anon,authenticated;
grant execute on function public.ko_session_user(text) to service_role;

create function public.ko_revoke_sessions() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from public.ko_app_sessions where user_id=old.id;
 return new;
end $$;
revoke all on function public.ko_revoke_sessions() from public,anon,authenticated;
create trigger ko_password_changed after update of encrypted_password on auth.users
 for each row when (old.encrypted_password is distinct from new.encrypted_password)
 execute function public.ko_revoke_sessions();
create trigger ko_access_changed after update of active,role,staff_id,member_id on public.profiles
 for each row when (old.active is distinct from new.active or old.role is distinct from new.role
 or old.staff_id is distinct from new.staff_id or old.member_id is distinct from new.member_id)
 execute function public.ko_revoke_sessions();
notify pgrst,'reload schema';
commit;
