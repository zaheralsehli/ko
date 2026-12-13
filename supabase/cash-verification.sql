begin;
alter table public.cash_days add column counts jsonb not null default '[]'::jsonb,
 add column original_count numeric(14,2);
update public.cash_days set original_count=counted where closed_at is not null;
create or replace function public.cash_day_action(p_unit text,p_action text,p_actor uuid,p_id uuid default null,p_count numeric default null,p_note text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 d cash_days%rowtype; bal numeric; today date; administrator boolean;
begin
 select role='admin' into administrator from profiles where id=p_actor and active;
 if not coalesce(administrator,false) and not exists(
  select from profiles p join staff s on p.staff_id=s.id where p.id=p_actor and p.active and p.role='coach'
  and s.supervises and s.department=p_unit and p_action in ('open','close','recount')
 ) then raise exception 'Denied'; end if;
 perform id from finance_accounts where code='CASH-MAIN' for update;
 today:=(clock_timestamp() at time zone 'Asia/Damascus')::date;
 select balance into strict bal from shift_balances where unit=p_unit;
 if p_action='open' then
  if exists(select from cash_days where unit=p_unit and (business_day=today or closed_at is null)) then raise exception 'Existing day'; end if;
  insert into cash_days(unit,business_day,opened_by,opening) values(p_unit,today,p_actor,bal) returning * into d;
 elsif p_action='close' then
  select * into d from cash_days where id=p_id and unit=p_unit and closed_at is null for update;
  if not found or p_count is null or p_count<0 then raise exception 'Invalid day'; end if;
  if bal<>p_count and nullif(trim(p_note),'') is null then raise exception 'Explain difference'; end if;
  update cash_days set closed_at=clock_timestamp(),closed_by=p_actor,expected=bal,counted=p_count,counts=jsonb_build_array(jsonb_build_object('amount',p_count,'at',clock_timestamp(),'actor',p_actor,'note',p_note)),explanation=p_note where id=d.id returning * into d;
 elsif p_action='recount' then
  select * into d from cash_days where id=p_id and unit=p_unit and closed_at is not null and received_at is null for update;
  if not found or p_count is null or p_count<0 or exists(select from cash_days where unit=p_unit and business_day>d.business_day)
    then raise exception 'Invalid day'; end if;
  if (p_count<>d.expected or (jsonb_array_length(d.counts)>0 and p_count<>d.counted)) and nullif(trim(p_note),'') is null then raise exception 'Explain difference'; end if;
  update cash_days set counted=p_count,counts=counts||jsonb_build_array(jsonb_build_object('amount',p_count,'at',clock_timestamp(),'actor',p_actor,'note',p_note))
    where id=d.id returning * into d;
 elsif p_action='receive' and p_unit<>'office' then
  select * into d from cash_days where id=p_id and unit=p_unit and closed_at is not null and received_at is null for update;
  if not found or jsonb_array_length(d.counts)=0 or p_count is distinct from d.counted or d.counted<>d.expected or d.counted<=0 or bal<>d.counted
   or exists(select from cash_days where unit=p_unit and business_day>d.business_day)
   then raise exception 'Review required'; end if;
  perform public.ensure_cash_day('office',p_actor);
  update cash_days set received_at=clock_timestamp(),received_by=p_actor where id=d.id returning * into d;
 else raise exception 'Invalid day';
 end if;
 return to_jsonb(d);
end $$;
revoke all on function public.cash_day_action from public,anon,authenticated;
grant execute on function public.cash_day_action to service_role;

notify pgrst,'reload schema';
commit;
