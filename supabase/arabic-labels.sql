-- Arabic names for system accounts and automatic voucher titles.
-- The finance functions keep their internal English titles; a trigger stores the Arabic wording.
begin;

create table if not exists public.voucher_title_labels (english text primary key, arabic text not null);
alter table public.voucher_title_labels enable row level security;
revoke all on public.voucher_title_labels from public, anon, authenticated;
grant select on public.voucher_title_labels to service_role;

insert into public.voucher_title_labels(english, arabic) values
  ('Course payment', 'دفعة اشتراك دورة'),
  ('Invoice payment', 'دفعة فاتورة'),
  ('Payment refund', 'استرداد دفعة'),
  ('Coach commission payout', 'صرف عمولة كابتن'),
  ('Partner distribution payout', 'صرف أرباح شريك'),
  ('Membership renewal', 'تجديد اشتراك'),
  ('Member subscriptions', 'اشتراكات المتدربين'),
  ('Approved profit period', 'فترة أرباح معتمدة'),
  ('Gym rent', 'إيجار الصالة'),
  ('Internet service', 'إنترنت'),
  ('Equipment repair', 'صيانة معدات'),
  ('Marketing campaign', 'حملة تسويق'),
  ('Club supply paid personally', 'مستلزمات للنادي دفعها شريك من حسابه')
on conflict (english) do update set arabic = excluded.arabic;

create or replace function public.ko_arabic_voucher_title() returns trigger
language plpgsql security definer set search_path = public as $$
declare label record;
begin
  if new.title is null then return new; end if;
  -- Titles people type themselves are kept as typed (and their retries must match).
  if tg_op = 'INSERT' and new.category in ('other_income','cash_deposit','operating_expense','cash_withdrawal','account_transfer') then return new; end if;
  select english, arabic into label from public.voucher_title_labels
    where new.title = english or new.title like english || ' %' or new.title like english || ':%'
    order by length(english) desc limit 1;
  if found then new.title := label.arabic || substr(new.title, length(label.english) + 1); end if;
  return new;
end $$;

drop trigger if exists ko_arabic_voucher_title_trigger on public.financial_vouchers;
create trigger ko_arabic_voucher_title_trigger before insert or update of title on public.financial_vouchers
  for each row execute function public.ko_arabic_voucher_title();

-- Translate titles already stored (the update fires the trigger).
update public.financial_vouchers v set title = v.title
  where exists (select from public.voucher_title_labels l where v.title = l.english or v.title like l.english || ' %' or v.title like l.english || ':%');

update public.finance_accounts set name = 'الصندوق الرئيسي' where code = 'CASH-MAIN' and name = 'Main cashbox';
update public.finance_accounts set name = 'الحساب البنكي الرئيسي' where code = 'BANK-MAIN' and name = 'Main bank account';
update public.finance_accounts set name = 'حساب تسوية الشركاء' where code = 'CLR-PARTNER' and name = 'Partner clearing';

commit;
