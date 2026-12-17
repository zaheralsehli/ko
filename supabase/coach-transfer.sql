begin;
-- Store the billing owner independently of later training assignments.
alter table public.invoices add column if not exists billing_coach_id uuid references public.staff(id);
create or replace function public.ko_invoice_owner() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if new.course_id is not null then
   select coach_id into new.billing_coach_id from courses where id=new.course_id;
 end if;
 return new;
end $$;
drop trigger if exists ko_invoice_owner on public.invoices;
create trigger ko_invoice_owner before insert on public.invoices for each row execute function public.ko_invoice_owner();

create or replace function public.finance_fill_payment_ownership() returns trigger
language plpgsql security definer set search_path=public as $$
declare bill invoices%rowtype;
begin
 if new.invoice_id is not null then
   select * into strict bill from invoices where id=new.invoice_id;
   if bill.member_id is distinct from new.member_id then raise exception 'Invoice member mismatch'; end if;
   if bill.course_id is not null then
     new.course_id:=bill.course_id;
     new.coach_id:=coalesce(bill.billing_coach_id,
       (select coach_id from payments where invoice_id=bill.id and coach_id is not null order by paid_at,id limit 1),
       (select coach_id from courses where id=bill.course_id));
     return new;
   end if;
 end if;
 if new.subscription_id is not null and (new.course_id is null or new.coach_id is null) then
   select s.course_id,c.coach_id into new.course_id,new.coach_id from subscriptions s left join courses c on c.id=s.course_id where s.id=new.subscription_id;
 end if;
 return new;
end $$;

create table if not exists public.ko_coach_transfers(
 id uuid primary key default gen_random_uuid(), member_id uuid not null references public.members on delete cascade,
 from_name text not null, to_name text not null, course_name text not null,
 from_coach uuid not null, to_coach uuid not null, to_course uuid not null,
 original_courses jsonb not null, actor uuid not null, reason text not null,
 request_id uuid not null unique, transferred_at timestamptz not null default clock_timestamp()
);
create index if not exists ko_transfer_member on public.ko_coach_transfers(member_id,transferred_at desc);
alter table public.ko_coach_transfers enable row level security;
revoke all on public.ko_coach_transfers from public,anon,authenticated,service_role;

create or replace function public.ko_transfer_coach(p_member uuid,p_from uuid,p_to uuid,p_course uuid,p_actor uuid,p_reason text,p_key uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare
 m members%rowtype; dest courses%rowtype; old_staff staff%rowtype; new_staff staff%rowtype;
 today date:=(now() at time zone 'Asia/Damascus')::date;
 prior ko_coach_transfers%rowtype; changed jsonb; tid uuid;
begin
 select * into strict m from members where id=p_member for update;
 select * into strict old_staff from staff where id=p_from;
 if not exists(select from profiles p left join staff s on p.staff_id=s.id where p.active and p.id=p_actor
    and (p.role='admin' or (p.role='coach' and s.supervises and s.employment_status='نشط' and s.department=old_staff.department)))
 then raise exception 'Denied'; end if;
 select * into prior from ko_coach_transfers where request_id=p_key;
 if found then
   if (prior.member_id,prior.from_coach,prior.to_coach,prior.to_course,prior.actor,prior.reason) is distinct from
      (p_member,p_from,p_to,p_course,p_actor,p_reason) then raise exception 'Stale'; end if;
   return prior.id;
 end if;
 if m.assigned_coach_id is distinct from p_from or nullif(btrim(p_reason),'') is null then raise exception 'Stale'; end if;
 if m.resume_on>today then raise exception 'Frozen'; end if;
 select * into dest from courses where id=p_course and status='نشط' for update;
 if not found or dest.coach_id is null or dest.coach_id=p_from or dest.coach_id is distinct from p_to then raise exception 'Invalid target'; end if;
 select * into strict new_staff from staff where id=dest.coach_id for share;
 if new_staff.supervises or new_staff.employment_status<>'نشط' or new_staff.department is null
    or new_staff.department is distinct from old_staff.department then raise exception 'Denied'; end if;
 perform 1 from subscriptions where member_id=p_member and end_date>=today and status in ('نشط','بانتظار الدفع') for update;
 if exists(select from subscriptions s left join courses c on s.course_id=c.id where s.member_id=p_member
    and s.end_date>=today and s.status in ('نشط','بانتظار الدفع') and c.coach_id is distinct from p_from)
 then raise exception 'Conflicting courses'; end if;
 select coalesce(jsonb_object_agg(id::text,course_id),'{}') into changed from subscriptions
 where member_id=p_member and end_date>=today and status in ('نشط','بانتظار الدفع');
 if changed<>'{}'::jsonb and (select count(distinct member_id) from subscriptions
   where course_id=p_course and status in ('نشط','بانتظار الدفع') and end_date>=today)>=dest.capacity
 then raise exception 'Full'; end if;
 update subscriptions set course_id=p_course where member_id=p_member and changed ? id::text;
 update members set assigned_coach_id=dest.coach_id,training_schedule=dest.schedule,plan_name=dest.name where id=p_member;
 insert into ko_coach_transfers(from_name,to_name,course_name,member_id,from_coach,to_coach,to_course,original_courses,actor,reason,request_id)
 values(old_staff.full_name,new_staff.full_name,dest.name,p_member,p_from,dest.coach_id,p_course,changed,p_actor,p_reason,p_key) returning id into tid;
 insert into audit_logs(actor_id,action,entity_type,entity_id,metadata)
 values(p_actor,'transfer_coach','members',p_member,jsonb_build_object('transfer',tid,'from',p_from,'to',dest.coach_id,'course',p_course,'reason',p_reason));
 return tid;
end $$;
revoke all on function public.ko_transfer_coach from public,anon,authenticated;
grant execute on function public.ko_transfer_coach to service_role;

-- A renewal submitted from an old tab must not bill the previous coach.
create or replace function public.ko_check_transfer() returns trigger language plpgsql security definer set search_path=public as $$
declare assigned uuid;
begin
 select assigned_coach_id into assigned from members where id=new.member_id for update;
 if exists(select from ko_coach_transfers where member_id=new.member_id)
   and not exists(select from courses where id=new.course_id and coach_id=assigned)
 then raise exception 'Coach changed'; end if;
 return new;
end $$;
drop trigger if exists ko_check_transfer on public.subscriptions;
create trigger ko_check_transfer before insert on public.subscriptions for each row execute function public.ko_check_transfer();
grant select on public.ko_coach_transfers to service_role;
notify pgrst,'reload schema';
commit;
