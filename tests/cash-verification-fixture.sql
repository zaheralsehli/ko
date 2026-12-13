-- Only run on a restored KO demo database with one unreceived legacy men's closing and zero office balance.
-- psql -X -v ON_ERROR_STOP=1; all changes are rolled back.
begin;
do $$
declare
 m uuid; w uuid; a uuid; d cash_days%rowtype; b numeric;
begin
 select p.id into strict m from profiles p join staff s on s.id=p.staff_id where s.staff_code='MIRZA' and p.active;
 select p.id into strict w from profiles p join staff s on s.id=p.staff_id where s.staff_code='SAMIRA' and p.active;
 select id into strict a from profiles where role='admin' and active limit 1;
 select * into strict d from cash_days where unit='men' and closed_at is not null and received_at is null order by business_day desc limit 1;
 b:=d.expected;
 assert d.original_count=b and d.counts='[]'::jsonb;
 begin
  perform cash_day_action('men','receive',a,d.id,b);
  raise exception 'unverified!';
 exception when raise_exception then if sqlerrm<>'Review required' then raise; end if; end;
 begin
  perform cash_day_action('men','recount',w,d.id,b);
  raise exception 'cross!';
 exception when raise_exception then if sqlerrm<>'Denied' then raise; end if; end;
 begin
  perform cash_day_action('men','recount',m,d.id,b-1);
  raise exception 'missing note!';
 exception when raise_exception then if sqlerrm<>'Explain difference' then raise; end if; end;
 perform cash_day_action('men','recount',m,d.id,b-1,'test shortage');
 begin
  perform cash_day_action('men','receive',a,d.id,b-1);
  raise exception 'unbalanced!';
 exception when raise_exception then if sqlerrm<>'Review required' then raise; end if; end;
 perform cash_day_action('men','recount',m,d.id,b,'test correction');
 begin
  perform cash_day_action('men','receive',a,d.id,b-1);
  raise exception 'mismatch!';
 exception when raise_exception then if sqlerrm<>'Review required' then raise; end if; end;
 perform cash_day_action('men','receive',a,d.id,b);
 assert (select balance from shift_balances where unit='men')=0;
 assert (select balance from shift_balances where unit='office')=b;
 assert (select jsonb_array_length(counts) from cash_days where id=d.id)=2;
 begin
  perform cash_day_action('men','receive',a,d.id,b);
  raise exception 'duplicate!';
 exception when raise_exception then if sqlerrm<>'Review required' then raise; end if; end;
end $$;
rollback;
