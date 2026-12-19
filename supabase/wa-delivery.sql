begin;
create table if not exists public.ko_wa_consent(
 member_id uuid primary key references members(id) on delete cascade,
 phone text not null, granted_at timestamptz not null default now(), granted_by uuid not null references profiles(id)
);
create table if not exists public.ko_wa_dispatch(
 event_key text primary key, attempted_at timestamptz not null default now(),
 state text not null default 'review', message_id text
);
alter table ko_wa_consent enable row level security;
alter table ko_wa_dispatch enable row level security;
revoke all on ko_wa_consent,ko_wa_dispatch from public,anon,authenticated;
create or replace function public.ko_wa_claim() returns jsonb language plpgsql set search_path=public as $$
declare today date:=(now() at time zone 'Asia/Damascus')::date; candidate record;
begin
 for candidate in
 with eligible as (
  select m.id,m.full_name,m.renewal_date,m.membership_status,m.resume_on,c.phone,c.granted_at
  from members m join ko_wa_consent c on m.id=c.member_id and c.phone=coalesce(nullif(trim(m.whatsapp),''),m.phone)
 ), events as (
  select 'receipt:'||p.id as key,'receipt' as kind,e.phone,
    jsonb_build_array(e.full_name,p.invoice_number,to_char(p.paid_at at time zone 'Asia/Damascus','YYYY-MM-DD'),p.amount,p.method) as args
  from eligible e join payments p on p.member_id=e.id join invoices i on i.id=p.invoice_id and i.member_id=e.id
  where p.paid_at>=greatest(e.granted_at,now()-interval '24 hours') and p.paid_at<=now() and p.refunded_amount=0 and p.amount>0 and p.currency='SYP' and i.status<>'void'
  union all
  select 'renew:'||e.id||':'||e.renewal_date,'renew',e.phone,jsonb_build_array(e.full_name,e.renewal_date)
  from eligible e where e.membership_status='نشط' and coalesce(e.resume_on,today)<=today
    and e.renewal_date between today and today+3 and extract(hour from now() at time zone 'Asia/Damascus') between 10 and 18
 ) select * from events where not exists(select from ko_wa_dispatch d where d.event_key=events.key) order by key limit 1
 loop
   insert into ko_wa_dispatch(event_key) values(candidate.key) on conflict do nothing;
   if found then return to_jsonb(candidate);end if;
 end loop;
 return null;
end $$;
revoke all on function ko_wa_claim() from public,anon,authenticated,service_role;
commit;
