-- KO Fighters Finance Center migration
-- Run after supabase/schema.sql. This migration is additive and rerunnable.
-- It preserves historical payment, invoice and movement rows.

create table if not exists public.finance_accounts (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  kind text not null check (kind in ('cashbox','bank','partner_clearing','receivable','payable')),
  currency text not null default 'SYP',
  opening_balance numeric(14,2) not null default 0,
  allow_negative boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.financial_vouchers (
  id uuid primary key default gen_random_uuid(),
  voucher_number text unique,
  voucher_type text not null check (voucher_type in ('income','expense','payment','transfer','distribution','refund','adjustment')),
  direction text not null check (direction in ('income','expense','transfer')),
  status text not null default 'draft' check (status in ('draft','pending_approval','approved','partially_paid','paid','void')),
  occurred_at timestamptz not null default now(), currency text not null default 'SYP',
  amount numeric(14,2) not null check (amount > 0),
  source_account_id uuid references public.finance_accounts(id) on delete restrict,
  destination_account_id uuid references public.finance_accounts(id) on delete restrict,
  payment_method text, category text not null default 'other', title text not null, reason text, notes text,
  member_id uuid references public.members(id) on delete set null,
  course_id uuid references public.courses(id) on delete set null,
  coach_id uuid references public.staff(id) on delete set null,
  partner_id uuid, invoice_id uuid references public.invoices(id) on delete set null,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  payment_id uuid references public.payments(id) on delete set null,
  sale_id uuid references public.sales(id) on delete set null,
  related_voucher_id uuid references public.financial_vouchers(id) on delete restrict,
  idempotency_key text unique, created_by uuid references public.profiles(id) on delete set null,
  approved_by uuid references public.profiles(id) on delete set null, approved_at timestamptz,
  paid_by uuid references public.profiles(id) on delete set null, paid_at timestamptz,
  voided_by uuid references public.profiles(id) on delete set null, voided_at timestamptz, void_reason text,
  created_at timestamptz not null default now(),
  check ((direction <> 'transfer') or (source_account_id is not null and destination_account_id is not null and source_account_id <> destination_account_id))
);

create table if not exists public.financial_transaction_lines (
  id uuid primary key default gen_random_uuid(), voucher_id uuid not null references public.financial_vouchers(id) on delete restrict,
  account_id uuid not null references public.finance_accounts(id) on delete restrict,
  line_type text not null check (line_type in ('debit','credit')),
  amount numeric(14,2) not null check (amount > 0), memo text, created_at timestamptz not null default now()
);

create table if not exists public.finance_partners (
  id uuid primary key default gen_random_uuid(), profile_id uuid references public.profiles(id) on delete set null,
  staff_id uuid references public.staff(id) on delete set null,
  name text not null unique, partner_type text not null check (partner_type in ('investor','management','partner')),
  active boolean not null default true, created_at timestamptz not null default now()
);
alter table public.financial_vouchers add column if not exists partner_id uuid references public.finance_partners(id) on delete set null;
do $$ begin
  alter table public.financial_vouchers add constraint financial_vouchers_partner_fk foreign key (partner_id) references public.finance_partners(id) on delete set null;
exception when duplicate_object then null; end $$;

create table if not exists public.course_commission_rules (
  id uuid primary key default gen_random_uuid(), course_id uuid references public.courses(id) on delete cascade,
  coach_id uuid not null references public.staff(id) on delete restrict,
  percentage numeric(5,2) not null default 50 check (percentage between 0 and 100),
  effective_from date not null default current_date, effective_to date, active boolean not null default true,
  applies_to_partner_coach boolean not null default true, created_by uuid references public.profiles(id) on delete set null,
  approved_by uuid references public.profiles(id) on delete set null, approved_at timestamptz, created_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);

create table if not exists public.coach_commission_entries (
  id uuid primary key default gen_random_uuid(), payment_id uuid not null unique references public.payments(id) on delete restrict,
  course_id uuid not null references public.courses(id) on delete restrict,
  coach_id uuid not null references public.staff(id) on delete restrict,
  voucher_id uuid references public.financial_vouchers(id) on delete set null,
  rule_id uuid references public.course_commission_rules(id) on delete set null,
  percentage_snapshot numeric(5,2) not null check (percentage_snapshot between 0 and 100),
  paid_revenue numeric(14,2) not null check (paid_revenue >= 0), refunded_revenue numeric(14,2) not null default 0 check (refunded_revenue >= 0),
  accrued_amount numeric(14,2) not null check (accrued_amount >= 0), paid_amount numeric(14,2) not null default 0 check (paid_amount >= 0),
  reversed_amount numeric(14,2) not null default 0 check (reversed_amount >= 0), status text not null default 'accrued' check (status in ('accrued','partially_paid','paid','reversed')),
  created_at timestamptz not null default now(), constraint coach_commission_reversal_limit check (reversed_amount <= accrued_amount)
);
-- Refunds after a payout can create a recoverable amount.
alter table public.coach_commission_entries drop constraint if exists coach_commission_entries_check;
do $$ begin
  alter table public.coach_commission_entries add constraint coach_commission_reversal_limit check (reversed_amount <= accrued_amount);
exception when duplicate_object then null; end $$;

create table if not exists public.coach_payout_allocations (
  id uuid primary key default gen_random_uuid(), payout_id uuid not null references public.coach_payouts(id) on delete restrict,
  commission_entry_id uuid not null references public.coach_commission_entries(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0), unique(payout_id, commission_entry_id)
);

create table if not exists public.partner_profit_rules (
  id uuid primary key default gen_random_uuid(), partner_id uuid not null references public.finance_partners(id) on delete restrict,
  percentage numeric(5,2) not null check (percentage between 0 and 100),
  effective_from date not null default current_date, effective_to date, active boolean not null default true,
  partner_coach_mode text not null default 'both' check (partner_coach_mode in ('commission_only','profit_share_only','both')),
  locked_at timestamptz, created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);

create table if not exists public.partner_ledger_entries (
  id uuid primary key default gen_random_uuid(), partner_id uuid not null references public.finance_partners(id) on delete restrict,
  voucher_id uuid references public.financial_vouchers(id) on delete set null,
  entry_type text not null check (entry_type in ('capital','club_payable','partner_receivable','profit_distribution','distribution_paid','deduction','settlement','reimbursement')),
  direction text not null check (direction in ('credit_to_partner','debit_to_partner')),
  amount numeric(14,2) not null check (amount > 0), occurred_at timestamptz not null default now(),
  reason text not null, created_at timestamptz not null default now()
);

create table if not exists public.expense_responsibility_allocations (
  id uuid primary key default gen_random_uuid(), voucher_id uuid not null references public.financial_vouchers(id) on delete restrict,
  partner_id uuid not null references public.finance_partners(id) on delete restrict,
  allocation_percent numeric(5,2), allocation_amount numeric(14,2), settlement_method text not null default 'deduct_distribution' check (settlement_method in ('club_payable','deduct_distribution','partner_receivable')),
  created_at timestamptz not null default now(),
  check ((allocation_percent is not null and allocation_percent > 0 and allocation_percent <= 100) or (allocation_amount is not null and allocation_amount > 0))
);

create table if not exists public.finance_cash_closings (
  id uuid primary key default gen_random_uuid(), account_id uuid not null references public.finance_accounts(id) on delete restrict,
  closing_date date not null, opening_cash numeric(14,2) not null default 0, expected_cash numeric(14,2) not null default 0,
  actual_cash numeric(14,2), difference numeric(14,2), explanation text, attachment_url text,
  status text not null default 'open' check (status in ('open','submitted','approved','discrepancy')),
  created_by uuid references public.profiles(id) on delete set null, approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz, created_at timestamptz not null default now(), unique(account_id, closing_date)
);

create table if not exists public.finance_attachments (
  id uuid primary key default gen_random_uuid(), voucher_id uuid not null references public.financial_vouchers(id) on delete cascade,
  url text not null, file_name text not null, mime_type text, uploaded_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now()
);
create table if not exists public.finance_audit_logs (
  id bigint generated always as identity primary key, voucher_id uuid references public.financial_vouchers(id) on delete restrict,
  actor_id uuid references public.profiles(id) on delete set null, action text not null, before_data jsonb, after_data jsonb,
  created_at timestamptz not null default now()
);

-- Existing documents keep their identity, while course ownership becomes explicit.
alter table public.payments add column if not exists course_id uuid references public.courses(id) on delete set null;
alter table public.payments add column if not exists coach_id uuid references public.staff(id) on delete set null;
alter table public.payments add column if not exists discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0);
alter table public.payments add column if not exists refunded_amount numeric(14,2) not null default 0 check (refunded_amount >= 0);
alter table public.payments add column if not exists currency text not null default 'SYP';
alter table public.invoices add column if not exists subscription_id uuid references public.subscriptions(id) on delete set null;
alter table public.invoices add column if not exists course_id uuid references public.courses(id) on delete set null;
alter table public.invoices add column if not exists discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0);
alter table public.invoices add column if not exists refunded_amount numeric(14,2) not null default 0 check (refunded_amount >= 0);

-- Keep the legacy renewal workflow atomic while preserving the course and
-- subscription relationship required by the Finance Center.
create table if not exists public.membership_renewal_requests (
  request_key text primary key,
  request_data jsonb not null,
  renewal jsonb not null
);
alter table public.membership_renewal_requests enable row level security;

create or replace function public.renew_membership(p_member_id uuid, p_course_id uuid, p_end_date date, p_amount numeric, p_paid boolean, p_method text, p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare subscription_id uuid; invoice_id uuid; payment_id uuid; movement_id uuid;
  request_data jsonb;
  result jsonb;
  previous public.membership_renewal_requests%rowtype;
  previous_payment public.payments%rowtype;
  method text := coalesce(p_method,'cash');
begin
  if coalesce(auth.role(),'') <> 'service_role' and not coalesce(public.is_admin(),false) then raise exception 'Admin only'; end if;
  if p_amount is null or p_amount <= 0 or p_end_date is null or p_end_date < current_date or p_paid is null then
    raise exception 'Invalid renewal values';
  end if;
  request_data := jsonb_build_array(p_member_id,p_course_id,p_end_date,p_amount,p_paid,method);
  if p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtextextended('membership-renewal:'||p_idempotency_key,0));
    select * into previous from public.membership_renewal_requests r where r.request_key=p_idempotency_key;
    if found then
      if previous.request_data <> request_data then raise exception 'Renewal key already used for another request'; end if;
      return previous.renewal || jsonb_build_object('idempotent',true);
    end if;

    -- Preserve requests already completed by the previous paid-only implementation.
    select p.* into previous_payment from public.payments p where p.idempotency_key=p_idempotency_key;
    if found then
      if not p_paid or previous_payment.member_id <> p_member_id or previous_payment.amount <> p_amount
        or previous_payment.method is distinct from method or not exists (
          select from public.subscriptions s where s.id=previous_payment.subscription_id
            and s.course_id=p_course_id and s.end_date=p_end_date
        ) then
        raise exception 'Renewal key already used for another request';
      end if;
      select m.id into movement_id from public.finance_movements m
        where m.source_type='payment' and m.source_id=previous_payment.id limit 1;
      return jsonb_build_object('subscription_id',previous_payment.subscription_id,'invoice_id',previous_payment.invoice_id,
        'payment_id',previous_payment.id,'movement_id',movement_id,'idempotent',true);
    end if;
  end if;
  if not exists (select from public.courses c where c.id=p_course_id and c.status='نشط') then
    raise exception 'Course must be active';
  end if;
  insert into public.subscriptions(member_id,course_id,start_date,end_date,status,amount)
    values(p_member_id,p_course_id,current_date,p_end_date,case when p_paid then 'نشط' else 'بانتظار الدفع' end,p_amount) returning id into subscription_id;
  insert into public.invoices(member_id,subscription_id,course_id,title,total,status,due_date)
    values(p_member_id,subscription_id,p_course_id,'Membership renewal',p_amount,case when p_paid then 'paid' else 'issued' end,current_date) returning id into invoice_id;
  if p_paid then
    insert into public.payments(member_id,subscription_id,invoice_id,amount,method,idempotency_key)
      values(p_member_id,subscription_id,invoice_id,p_amount,method,p_idempotency_key) returning id into payment_id;
    insert into public.finance_movements(title,account_name,category,amount,direction,payment_method,source_type,source_id,idempotency_key)
      values('Membership renewal','Member subscriptions','subscriptions',p_amount,'in',method,'payment',payment_id,p_idempotency_key) returning id into movement_id;
  end if;
  update public.members m set renewal_date=p_end_date,membership_status=case when p_paid then 'نشط' else 'بانتظار الدفع' end,
    assigned_coach_id=coalesce(m.assigned_coach_id,c.coach_id), plan_name=c.name,monthly_fee=p_amount
    from public.courses c where m.id=p_member_id and c.id=p_course_id;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
    values(null,'renew_membership','members',p_member_id,jsonb_build_object('subscription_id',subscription_id,'invoice_id',invoice_id,'payment_id',payment_id,'movement_id',movement_id));
  result := jsonb_build_object('subscription_id',subscription_id,'invoice_id',invoice_id,'payment_id',payment_id,'movement_id',movement_id,'idempotent',false);
  if p_idempotency_key is not null then
    insert into public.membership_renewal_requests values(p_idempotency_key,request_data,result);
  end if;
  return result;
end $$;
revoke all on function public.renew_membership(uuid,uuid,date,numeric,boolean,text,text) from public, authenticated;
grant execute on function public.renew_membership(uuid,uuid,date,numeric,boolean,text,text) to service_role;

create index if not exists financial_vouchers_occurred_idx on public.financial_vouchers(occurred_at desc, status);
create index if not exists financial_vouchers_course_idx on public.financial_vouchers(course_id, occurred_at desc);
create index if not exists commission_entries_coach_idx on public.coach_commission_entries(coach_id, status);
create index if not exists partner_ledger_partner_idx on public.partner_ledger_entries(partner_id, occurred_at desc);
create index if not exists payments_course_idx on public.payments(course_id, paid_at desc);

create table if not exists public.finance_voucher_counters (
  prefix text not null, period text not null, last_number bigint not null,
  primary key (prefix,period)
);
alter table public.finance_voucher_counters enable row level security;

insert into public.finance_voucher_counters(prefix,period,last_number)
select split_part(voucher_number,'-',1),split_part(voucher_number,'-',2),max(split_part(voucher_number,'-',3)::bigint)
from public.financial_vouchers where voucher_number ~ '^[A-Z]+-[0-9]{6}-[0-9]{1,15}$'
group by 1,2
on conflict (prefix,period) do update
  set last_number=greatest(finance_voucher_counters.last_number,excluded.last_number);

create or replace function public.finance_voucher_number() returns trigger language plpgsql security definer set search_path = public as $$
declare v_prefix text; v_period text; serial_no bigint;
begin
  perform id from public.finance_accounts
    where id in (new.source_account_id,new.destination_account_id) order by id for update;
  if new.voucher_number is not null then return new; end if;
  v_prefix := case new.voucher_type when 'income' then 'INC' when 'expense' then 'EXP' when 'payment' then 'PAY'
    when 'transfer' then 'TRF' when 'distribution' then 'DST' when 'refund' then 'REF' else 'ADJ' end;
  v_period := to_char(new.occurred_at at time zone 'Asia/Damascus','YYYYMM');
  insert into public.finance_voucher_counters(prefix,period,last_number) values(v_prefix,v_period,1)
    on conflict (prefix,period) do update set last_number=finance_voucher_counters.last_number+1
    returning last_number into serial_no;
  new.voucher_number := v_prefix || '-' || v_period || '-' || lpad(serial_no::text,greatest(4,length(serial_no::text)),'0');
  return new;
end $$;
drop trigger if exists finance_voucher_number_trigger on public.financial_vouchers;
create trigger finance_voucher_number_trigger before insert on public.financial_vouchers for each row execute function public.finance_voucher_number();

create or replace function public.finance_post_voucher_lines() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('approved','partially_paid','paid') and exists (
    select from public.finance_cash_closings c
    where c.account_id in (new.source_account_id,new.destination_account_id)
      and c.closing_date=(new.occurred_at at time zone 'Asia/Damascus')::date and c.status='approved'
  ) then raise exception 'Cashbox day is closed'; end if;
  if new.direction = 'income' and new.destination_account_id is not null then
    insert into public.financial_transaction_lines(voucher_id,account_id,line_type,amount,memo) values(new.id,new.destination_account_id,'debit',new.amount,new.title);
  elsif new.direction = 'expense' and new.source_account_id is not null then
    insert into public.financial_transaction_lines(voucher_id,account_id,line_type,amount,memo) values(new.id,new.source_account_id,'credit',new.amount,new.title);
  elsif new.direction = 'transfer' then
    insert into public.financial_transaction_lines(voucher_id,account_id,line_type,amount,memo) values(new.id,new.source_account_id,'credit',new.amount,new.title),(new.id,new.destination_account_id,'debit',new.amount,new.title);
  end if;
  return new;
end $$;
drop trigger if exists finance_post_voucher_lines_trigger on public.financial_vouchers;
create trigger finance_post_voucher_lines_trigger after insert on public.financial_vouchers for each row execute function public.finance_post_voucher_lines();

create or replace function public.finance_fill_payment_ownership() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.subscription_id is not null and (new.course_id is null or new.coach_id is null) then
    select s.course_id, c.coach_id into new.course_id, new.coach_id from public.subscriptions s left join public.courses c on c.id=s.course_id where s.id=new.subscription_id;
  end if;
  return new;
end $$;
drop trigger if exists finance_fill_payment_ownership_trigger on public.payments;
create trigger finance_fill_payment_ownership_trigger before insert or update of subscription_id on public.payments for each row execute function public.finance_fill_payment_ownership();

create or replace function public.finance_payment_account_code(p_method text) returns text
language sql immutable set search_path = public as $$
  select case
    when lower(trim(p_method)) in ('تحويل بنكي','bank','bank transfer','bank_transfer','transfer','card','بطاقة') then 'BANK-MAIN'
    when lower(trim(p_method)) in ('محفظة إلكترونية','محفظة الكترونية','wallet','e-wallet','e_wallet') then 'WALLET-MAIN'
    else 'CASH-MAIN' end
$$;

create or replace function public.finance_post_course_payment() returns trigger language plpgsql security definer set search_path = public as $$
declare rule_row public.course_commission_rules%rowtype; pct numeric(5,2) := 50;
  voucher uuid; gross_commission numeric(14,2); reversed numeric(14,2); deposit_account uuid;
begin
  select id into deposit_account from public.finance_accounts where code=public.finance_payment_account_code(new.method) and active;
  if deposit_account is null then raise exception 'Payment account is unavailable'; end if;
  insert into public.financial_vouchers(voucher_type,direction,status,amount,title,category,payment_method,destination_account_id,member_id,course_id,coach_id,invoice_id,subscription_id,payment_id,idempotency_key,occurred_at)
    values('income','income','paid',new.amount,case when new.course_id is null then 'Invoice payment' else 'Course payment' end,
      case when new.course_id is null then 'invoice_payment' else 'course_payment' end,new.method,deposit_account,new.member_id,new.course_id,new.coach_id,new.invoice_id,new.subscription_id,new.id,'payment-voucher-'||new.id,new.paid_at)
    returning id into voucher;
  if new.course_id is null or new.coach_id is null then return new; end if;
  select * into rule_row from public.course_commission_rules
    where active and coach_id=new.coach_id and (course_id is null or course_id=new.course_id)
      and effective_from <= new.paid_at::date and (effective_to is null or effective_to >= new.paid_at::date)
    order by case when course_id=new.course_id then 0 else 1 end, effective_from desc limit 1;
  pct := coalesce(rule_row.percentage,50);
  gross_commission := round(new.amount * pct / 100,2);
  reversed := gross_commission - round(greatest(new.amount-new.refunded_amount,0) * pct / 100,2);
  insert into public.coach_commission_entries(payment_id,course_id,coach_id,voucher_id,rule_id,percentage_snapshot,paid_revenue,refunded_revenue,accrued_amount,reversed_amount,status)
    values(new.id,new.course_id,new.coach_id,voucher,rule_row.id,pct,new.amount,new.refunded_amount,gross_commission,reversed,
      case when gross_commission=reversed then 'reversed' else 'accrued' end);
  return new;
end $$;
drop trigger if exists finance_post_course_payment_trigger on public.payments;
create trigger finance_post_course_payment_trigger after insert on public.payments for each row execute function public.finance_post_course_payment();

-- Normalize earlier commission rows using the saved percentage and original payment.
with amounts as (
  select e.id,p.amount,p.refunded_amount,round(p.amount*e.percentage_snapshot/100,2) as gross,
    round(greatest(p.amount-p.refunded_amount,0)*e.percentage_snapshot/100,2) as net
  from public.coach_commission_entries e join public.payments p on p.id=e.payment_id
)
update public.coach_commission_entries e set paid_revenue=a.amount, accrued_amount=a.gross,
  refunded_revenue=a.refunded_amount, reversed_amount=a.gross-a.net,
  status=case when a.net=0 then 'reversed' when e.paid_amount>=a.net then 'paid'
    when e.paid_amount>0 then 'partially_paid' else 'accrued' end
from amounts a where e.id=a.id and (e.paid_revenue,e.accrued_amount,e.refunded_revenue,e.reversed_amount)
  is distinct from (a.amount,a.gross,a.refunded_amount,a.gross-a.net);

create or replace function public.finance_sync_payment_refund() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.refunded_amount>new.amount then raise exception 'Refund exceeds the payment'; end if;
  update public.coach_commission_entries set
    refunded_revenue=new.refunded_amount,
    reversed_amount=accrued_amount-round((new.amount-new.refunded_amount)*percentage_snapshot/100,2),
    status=case when round((new.amount-new.refunded_amount)*percentage_snapshot/100,2)=0 then 'reversed'
      when paid_amount>=round((new.amount-new.refunded_amount)*percentage_snapshot/100,2) then 'paid'
      when paid_amount>0 then 'partially_paid' else 'accrued' end
    where payment_id=new.id;
  return new;
end $$;
drop trigger if exists finance_sync_payment_refund_trigger on public.payments;
create trigger finance_sync_payment_refund_trigger after update of refunded_amount on public.payments for each row execute function public.finance_sync_payment_refund();

create or replace function public.finance_partner_distribution_preview(p_start date, p_end date) returns jsonb language sql stable security definer set search_path = public as $$
  with totals as (
    select coalesce(sum(case when direction='income' and voucher_type not in ('refund','distribution')
      and category not in ('cash_deposit','partner_capital') then amount else 0 end),0) gross_income,
           coalesce(sum(case when voucher_type='refund' then amount else 0 end),0) refunds,
           coalesce(sum(case when direction='expense' and voucher_type not in ('refund','distribution') and category not in ('coach_commission','partner_distribution','cash_withdrawal')
             then greatest(0,amount-coalesce((select sum(a.allocation_amount) from public.expense_responsibility_allocations a
               where a.voucher_id=v.id and a.settlement_method in ('deduct_distribution','partner_receivable')),0)) else 0 end),0) operating_expenses
    from public.financial_vouchers v where status in ('approved','partially_paid','paid')
      and not (voucher_type='adjustment' and related_voucher_id is not null)
      and (occurred_at at time zone 'Asia/Damascus')::date between p_start and p_end
  ), commissions as (select coalesce(sum(accrued_amount-reversed_amount),0) amount from public.coach_commission_entries where (created_at at time zone 'Asia/Damascus')::date between p_start and p_end),
  rules as (select r.partner_id,r.percentage,p.name from public.partner_profit_rules r join public.finance_partners p on p.id=r.partner_id where r.active and p.active and r.effective_from<=p_end and (r.effective_to is null or r.effective_to>=p_start))
  select jsonb_build_object('gross_income',t.gross_income,'refunds',t.refunds,'coach_commissions',c.amount,'operating_expenses',t.operating_expenses,'distributable_net_profit',greatest(t.gross_income-t.refunds-c.amount-t.operating_expenses,0),'partners',coalesce((select jsonb_agg(jsonb_build_object('partner_id',partner_id,'name',name,'percentage',percentage,'entitlement',round(greatest(t.gross_income-t.refunds-c.amount-t.operating_expenses,0)*percentage/100,2))) from rules),'[]'::jsonb)) from totals t cross join commissions c
$$;

create or replace function public.finance_void_voucher(p_voucher_id uuid, p_reason text, p_actor_id uuid default null) returns uuid language plpgsql security definer set search_path = public as $$
declare original public.financial_vouchers%rowtype; reversal_id uuid;
begin
  if coalesce(auth.role(),'') <> 'service_role' and not coalesce(public.is_admin(),false) then raise exception 'Admin only'; end if;
  select * into original from public.financial_vouchers where id=p_voucher_id for update;
  if not found or original.status='void' or original.related_voucher_id is not null then raise exception 'Voucher cannot be voided'; end if;
  if original.payment_id is not null or original.category in ('coach_commission','partner_distribution','store_sale') then
    raise exception 'Reverse the linked payment or payout workflow instead';
  end if;
  if original.status in ('draft','pending_approval') then
    update public.financial_vouchers set status='void',voided_by=p_actor_id,voided_at=now(),void_reason=p_reason where id=p_voucher_id;
    return p_voucher_id;
  end if;
  perform p.id from public.finance_partners p
    where p.id in (select e.partner_id from public.partner_ledger_entries e where e.voucher_id=p_voucher_id)
    order by p.id for no key update;
  insert into public.financial_vouchers(voucher_type,direction,status,amount,title,category,reason,related_voucher_id,source_account_id,destination_account_id,member_id,course_id,coach_id,partner_id,invoice_id,subscription_id,payment_id)
    values('adjustment',case when original.direction='income' then 'expense' when original.direction='expense' then 'income' else 'transfer' end,'approved',original.amount,'Reversal '||original.voucher_number,original.category,p_reason,original.id,
      case when original.direction='income' then original.destination_account_id when original.direction='transfer' then original.destination_account_id end,
      case when original.direction='expense' then original.source_account_id when original.direction='transfer' then original.source_account_id end,
      original.member_id,original.course_id,original.coach_id,original.partner_id,original.invoice_id,original.subscription_id,original.payment_id) returning id into reversal_id;
  update public.financial_vouchers set status='void',voided_by=p_actor_id,voided_at=now(),void_reason=p_reason where id=p_voucher_id;
  insert into public.partner_ledger_entries(partner_id,voucher_id,entry_type,direction,amount,reason)
    select partner_id,reversal_id,'deduction','credit_to_partner',amount,p_reason
    from public.partner_ledger_entries where voucher_id=p_voucher_id and entry_type='deduction' and direction='debit_to_partner';
  insert into public.finance_audit_logs(voucher_id,actor_id,action,after_data) values(p_voucher_id,coalesce(p_actor_id,auth.uid()),'void',jsonb_build_object('reversal_voucher_id',reversal_id,'reason',p_reason));
  return reversal_id;
end $$;

create or replace view public.finance_account_balances as
select a.id,a.code,a.name,a.kind,a.currency,a.opening_balance + coalesce(sum(case when v.id is null then 0 when l.line_type='debit' then l.amount else -l.amount end),0) balance
from public.finance_accounts a left join public.financial_transaction_lines l on l.account_id=a.id
left join public.financial_vouchers v on v.id=l.voucher_id and v.status in ('approved','partially_paid','paid')
  and not (v.voucher_type='adjustment' and v.related_voucher_id is not null)
group by a.id;

-- Default accounts and the agreed partner structure. Existing rows are untouched.
insert into public.finance_accounts(code,name,kind) values ('CASH-MAIN','Main cashbox','cashbox'),('BANK-MAIN','Main bank account','bank'),('WALLET-MAIN','المحفظة الإلكترونية','bank'),('CLR-PARTNER','Partner clearing','partner_clearing') on conflict (code) do nothing;
insert into public.finance_partners(name,partner_type) values ('Dr Abdul Hakim','investor'),('Zaher','management'),('Coach Fahd','partner') on conflict (name) do nothing;
insert into public.partner_profit_rules(partner_id,percentage,effective_from,partner_coach_mode)
select id,case name when 'Dr Abdul Hakim' then 45 when 'Zaher' then 10 else 45 end,current_date,case when name='Coach Fahd' then 'both' else 'profit_share_only' end from public.finance_partners
where not exists (select 1 from public.partner_profit_rules r where r.partner_id=finance_partners.id and r.active);

alter table public.finance_accounts enable row level security; alter table public.financial_vouchers enable row level security; alter table public.financial_transaction_lines enable row level security;
alter table public.finance_partners enable row level security; alter table public.course_commission_rules enable row level security; alter table public.coach_commission_entries enable row level security;
alter table public.coach_payout_allocations enable row level security; alter table public.partner_profit_rules enable row level security; alter table public.partner_ledger_entries enable row level security;
alter table public.expense_responsibility_allocations enable row level security; alter table public.finance_cash_closings enable row level security; alter table public.finance_attachments enable row level security; alter table public.finance_audit_logs enable row level security;
do $$ declare t text; begin foreach t in array array['finance_accounts','financial_vouchers','financial_transaction_lines','finance_partners','course_commission_rules','coach_commission_entries','coach_payout_allocations','partner_profit_rules','partner_ledger_entries','expense_responsibility_allocations','finance_cash_closings','finance_attachments','finance_audit_logs'] loop execute format('drop policy if exists finance_admin_all on public.%I',t); execute format('create policy finance_admin_all on public.%I for all using (public.is_admin()) with check (public.is_admin())',t); end loop; end $$;
drop policy if exists finance_investor_own_partner on public.finance_partners;
create policy finance_investor_own_partner on public.finance_partners for select
  using (public.is_investor() and active and profile_id=auth.uid());
drop policy if exists finance_investor_vouchers on public.financial_vouchers;
create policy finance_investor_vouchers on public.financial_vouchers for select using (
  public.is_investor() and status in ('approved','partially_paid','paid')
  and partner_id in (select id from public.finance_partners where profile_id=auth.uid() and active)
);
drop policy if exists finance_coach_commissions on public.coach_commission_entries; create policy finance_coach_commissions on public.coach_commission_entries for select using (coach_id=(select staff_id from public.profiles where id=auth.uid()));
drop policy if exists finance_coach_rules on public.course_commission_rules; create policy finance_coach_rules on public.course_commission_rules for select using (coach_id=(select staff_id from public.profiles where id=auth.uid()));

revoke all on public.finance_account_balances from public, authenticated;
grant select on public.finance_account_balances to service_role;
revoke all on function public.finance_partner_distribution_preview(date,date) from public, authenticated;
grant execute on function public.finance_partner_distribution_preview(date,date) to service_role;
revoke all on function public.finance_void_voucher(uuid,text,uuid) from public, authenticated;
grant execute on function public.finance_void_voucher(uuid,text,uuid) to service_role;

-- A payout is allocated oldest-first against immutable commission snapshots. It is
-- intentionally an RPC so the voucher, payout, allocations, and balances succeed or fail together.
alter table public.coach_payouts add column if not exists voucher_id uuid references public.financial_vouchers(id) on delete set null;

create or replace function public.finance_create_coach_payout(
  p_coach_id uuid, p_amount numeric, p_source_account_id uuid, p_method text default 'cash', p_note text default null, p_idempotency_key text default null, p_actor_id uuid default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare payout_id uuid; voucher_id uuid; remaining numeric(14,2) := p_amount; entry record; allocation numeric(14,2);
  request_key text := 'coach-payout-'||coalesce(p_idempotency_key,gen_random_uuid()::text);
  existing public.financial_vouchers%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' and not coalesce(public.is_admin(),false) then raise exception 'Admin only'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be positive'; end if;
  if p_source_account_id is null then raise exception 'A source account is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(request_key,0));
  select v.* into existing from public.financial_vouchers v
    where v.category='coach_commission' and v.idempotency_key in (request_key,p_idempotency_key)
    order by (v.idempotency_key=request_key) desc limit 1;
  if found then
    if (existing.coach_id,existing.amount,existing.source_account_id,existing.payment_method,existing.notes)
      is distinct from (p_coach_id,p_amount,p_source_account_id,p_method,p_note) then
      raise exception 'Payout key already used for another request';
    end if;
    return (select p.id from public.coach_payouts p where p.voucher_id=existing.id);
  end if;
  perform id from public.finance_accounts where id=p_source_account_id and active and kind in ('cashbox','bank') for update;
  if not found then raise exception 'Account is unavailable'; end if;
  if exists(select 1 from public.finance_accounts where id=p_source_account_id and not allow_negative and (select balance from public.finance_account_balances where id=p_source_account_id) < p_amount) then raise exception 'Insufficient account balance'; end if;

  insert into public.financial_vouchers(voucher_type,direction,status,amount,title,category,payment_method,source_account_id,coach_id,idempotency_key,notes,paid_by,paid_at)
    values('payment','expense','paid',p_amount,'Coach commission payout','coach_commission',p_method,p_source_account_id,p_coach_id,request_key,p_note,coalesce(p_actor_id,auth.uid()),now())
    returning id into voucher_id;
  insert into public.coach_payouts(staff_id,amount,method,paid_at,note,voucher_id) values(p_coach_id,p_amount,p_method,now(),p_note,voucher_id) returning id into payout_id;

  for entry in select id, accrued_amount, paid_amount, reversed_amount from public.coach_commission_entries
    where coach_id=p_coach_id and accrued_amount > paid_amount + reversed_amount and status in ('accrued','partially_paid') order by created_at, id for update
  loop
    exit when remaining <= 0;
    allocation := least(remaining, entry.accrued_amount-entry.paid_amount-entry.reversed_amount);
    insert into public.coach_payout_allocations(payout_id,commission_entry_id,amount) values(payout_id,entry.id,allocation);
    update public.coach_commission_entries set paid_amount=paid_amount+allocation, status=case when paid_amount+allocation+reversed_amount >= accrued_amount then 'paid' else 'partially_paid' end where id=entry.id;
    remaining := remaining-allocation;
  end loop;
  if remaining > 0 then raise exception 'Payout exceeds the coach payable balance'; end if;
  insert into public.finance_audit_logs(voucher_id,actor_id,action,after_data) values(voucher_id,coalesce(p_actor_id,auth.uid()),'coach_payout',jsonb_build_object('payout_id',payout_id,'coach_id',p_coach_id,'amount',p_amount));
  return payout_id;
end $$;

create or replace function public.finance_audit_voucher_change() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op='INSERT' then insert into public.finance_audit_logs(voucher_id,actor_id,action,after_data) values(new.id,coalesce(new.created_by,auth.uid()),'created',to_jsonb(new)); return new; end if;
  insert into public.finance_audit_logs(voucher_id,actor_id,action,before_data,after_data) values(new.id,auth.uid(),'updated',to_jsonb(old),to_jsonb(new));
  return new;
end $$;
drop trigger if exists finance_audit_voucher_change_trigger on public.financial_vouchers;
create trigger finance_audit_voucher_change_trigger after insert or update on public.financial_vouchers for each row execute function public.finance_audit_voucher_change();

revoke all on function public.finance_create_coach_payout(uuid,numeric,uuid,text,text,text,uuid) from public, authenticated;
grant execute on function public.finance_create_coach_payout(uuid,numeric,uuid,text,text,text,uuid) to service_role;

create or replace function public.finance_record_invoice_payment(
  p_invoice_id uuid, p_member_id uuid, p_amount numeric, p_method text, p_key text, p_actor uuid
) returns jsonb language plpgsql security definer set search_path = public as $$
declare bill public.invoices%rowtype; payment public.payments%rowtype; outstanding numeric; request_key text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Service only'; end if;
  if p_amount is null or p_amount<=0 or p_key is null or p_key='' then raise exception 'Invalid payment'; end if;
  request_key := 'invoice-payment:'||p_key;
  perform pg_advisory_xact_lock(hashtextextended(request_key,0));
  select * into bill from public.invoices where id=p_invoice_id and member_id=p_member_id for update;
  if not found then raise exception 'Invoice not found'; end if;
  select * into payment from public.payments where idempotency_key=request_key;
  if found then
    if payment.invoice_id<>p_invoice_id or payment.amount<>p_amount or payment.method is distinct from p_method then
      raise exception 'Payment key already used for another request';
    end if;
  else
    if bill.status <> 'issued' then raise exception 'Invoice is not open'; end if;
    select bill.total-coalesce(sum(amount),0) into outstanding from public.payments where invoice_id=bill.id;
    if p_amount>outstanding then raise exception 'Payment exceeds invoice balance'; end if;
    insert into public.payments(member_id,subscription_id,invoice_id,course_id,amount,method,idempotency_key)
      values(p_member_id,bill.subscription_id,p_invoice_id,bill.course_id,p_amount,p_method,request_key) returning * into payment;
    insert into public.finance_movements(title,account_name,category,amount,direction,payment_method,source_type,source_id,idempotency_key)
      values('Invoice payment','Member subscriptions','subscriptions',p_amount,'in',p_method,'payment',payment.id,request_key);
    if p_amount=outstanding then
      update public.invoices set status='paid' where id=bill.id;
      update public.subscriptions set status='نشط' where id=bill.subscription_id and status='بانتظار الدفع';
      update public.members m set membership_status='نشط' where m.id=p_member_id and m.membership_status='بانتظار الدفع'
        and exists (select from public.subscriptions s where s.id=bill.subscription_id and s.end_date=m.renewal_date and s.end_date>=current_date);
    end if;
    insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
      values(p_actor,'invoice_payment','invoices',bill.id,jsonb_build_object('payment_id',payment.id,'amount',p_amount));
  end if;
  select bill.total-coalesce(sum(amount),0) into outstanding from public.payments where invoice_id=bill.id;
  return jsonb_build_object('payment_id',payment.id,'invoice_id',bill.id,'outstanding',outstanding);
end $$;
revoke all on function public.finance_record_invoice_payment(uuid,uuid,numeric,text,text,uuid) from public, authenticated;
grant execute on function public.finance_record_invoice_payment(uuid,uuid,numeric,text,text,uuid) to service_role;

create or replace function public.finance_refund_payment(
  p_payment_id uuid, p_member_id uuid, p_amount numeric, p_reason text, p_key text, p_actor uuid
) returns jsonb language plpgsql security definer set search_path = public as $$
declare payment public.payments%rowtype; original public.financial_vouchers%rowtype; refund public.financial_vouchers%rowtype;
  request_key text := 'payment-refund:'||p_key; funding_account uuid; original_invoice_id uuid;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Service only'; end if;
  if p_amount is null or p_amount<=0 or nullif(trim(p_reason),'') is null or nullif(p_key,'') is null then
    raise exception 'Invalid refund';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(request_key,0));
  select p.invoice_id into original_invoice_id from public.payments p where p.id=p_payment_id and p.member_id=p_member_id;
  perform id from public.invoices where id=original_invoice_id for update;
  select * into payment from public.payments p where p.id=p_payment_id and p.member_id=p_member_id for update;
  if not found then raise exception 'Payment not found'; end if;
  select * into refund from public.financial_vouchers v where v.idempotency_key=request_key;
  if found then
    if (refund.payment_id,refund.amount,refund.reason) is distinct from (p_payment_id,p_amount,p_reason) then
      raise exception 'Refund key already used for another request';
    end if;
    return to_jsonb(refund);
  end if;
  if p_amount>payment.amount-payment.refunded_amount then raise exception 'Refund exceeds the payment'; end if;
  select * into original from public.financial_vouchers v
    where v.payment_id=payment.id and v.voucher_type='income' and v.status='paid' order by v.created_at limit 1;
  if not found or original.destination_account_id is null then raise exception 'Original receipt is unavailable'; end if;
  funding_account := original.destination_account_id;
  perform id from public.finance_accounts where id=funding_account and active for update;
  if not found then raise exception 'Account is unavailable'; end if;
  if exists(select from public.finance_accounts a join public.finance_account_balances b on b.id=a.id
    where a.id=funding_account and not a.allow_negative and b.balance<p_amount) then raise exception 'Insufficient account balance'; end if;
  insert into public.financial_vouchers(voucher_type,direction,status,amount,title,category,payment_method,reason,source_account_id,
    member_id,course_id,coach_id,invoice_id,subscription_id,payment_id,related_voucher_id,idempotency_key,created_by,paid_by,paid_at)
    values('refund','expense','paid',p_amount,'Payment refund','refund',payment.method,p_reason,funding_account,
      p_member_id,payment.course_id,payment.coach_id,payment.invoice_id,payment.subscription_id,payment.id,original.id,request_key,p_actor,p_actor,now())
    returning * into refund;
  update public.payments set refunded_amount=refunded_amount+p_amount where id=payment.id;
  update public.invoices set refunded_amount=refunded_amount+p_amount where id=payment.invoice_id;
  insert into public.finance_audit_logs(voucher_id,actor_id,action,after_data)
    values(refund.id,p_actor,'payment_refund',jsonb_build_object('payment_id',payment.id,'amount',p_amount));
  return to_jsonb(refund);
end $$;
revoke all on function public.finance_refund_payment(uuid,uuid,numeric,text,text,uuid) from public, authenticated;
grant execute on function public.finance_refund_payment(uuid,uuid,numeric,text,text,uuid) to service_role;

create or replace function public.finance_create_manual_voucher(p_data jsonb, p_key text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare voucher public.financial_vouchers%rowtype;
  source_id uuid := nullif(p_data->>'source_account_id','')::uuid;
  destination_id uuid := nullif(p_data->>'destination_account_id','')::uuid;
  direction text := p_data->>'direction';
  category text := p_data->>'category';
  total numeric(14,2) := (p_data->>'amount')::numeric;
  allocations jsonb := coalesce(p_data->'allocations','[]');
  request_key text := 'manual-voucher:'||p_key;
  item record;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Service only'; end if;
  if p_key is null or p_key='' or total is null or total<=0 or nullif(p_data->>'title','') is null
    or not coalesce((direction='income' and source_id is null and destination_id is not null)
      or (direction='expense' and destination_id is null and source_id is not null)
      or (direction='transfer' and source_id is not null and destination_id is not null and source_id<>destination_id),false)
    or jsonb_typeof(allocations)<>'array'
    or (allocations<>'[]' and (direction<>'expense' or category<>'operating_expense'))
    then raise exception 'Invalid voucher data';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(request_key,0));
  select v.* into voucher from public.financial_vouchers v where v.idempotency_key=request_key;
  if found then
    if (voucher.amount,voucher.direction,voucher.category,voucher.title,voucher.reason,voucher.notes,voucher.source_account_id,voucher.destination_account_id)
      is distinct from (total,direction,category,p_data->>'title',p_data->>'reason',p_data->>'notes',source_id,destination_id)
        or coalesce((select jsonb_agg(jsonb_build_object('partner_id',a.partner_id,'amount',a.allocation_amount) order by a.partner_id)
          from public.expense_responsibility_allocations a where a.voucher_id=voucher.id),'[]'::jsonb)
          <> coalesce((select jsonb_agg(jsonb_build_object('partner_id',b.partner_id,'amount',b.amount) order by b.partner_id)
            from jsonb_to_recordset(allocations) b(partner_id uuid,amount numeric)), '[]'::jsonb) then
      raise exception 'Voucher key already used for another request';
    end if;
    return to_jsonb(voucher);
  end if;
  perform p.id from public.finance_partners p
    where p.id in (select a.partner_id from jsonb_to_recordset(allocations) a(partner_id uuid))
    order by p.id for no key update;
  perform id from public.finance_accounts where id in (source_id,destination_id) order by id for update;
  if (source_id is not null and not exists (select from public.finance_accounts a where a.id=source_id and a.active))
    or (destination_id is not null and not exists (select from public.finance_accounts a where a.id=destination_id and a.active))
    then raise exception 'Account is unavailable';
  end if;
  if source_id is not null and exists (
    select from public.finance_accounts a join public.finance_account_balances b on b.id=a.id
    where a.id=source_id and not a.allow_negative and b.balance<total
  ) then raise exception 'Insufficient account balance'; end if;
  if exists (
    select from jsonb_to_recordset(allocations) a(partner_id uuid,amount numeric)
    left join public.finance_partners p on p.id=a.partner_id and p.active
    where p.id is null or a.amount is null or a.amount<=0 or a.amount<>round(a.amount,2)
  ) or (select coalesce(sum(a.amount),0)>total or count(*)<>count(distinct a.partner_id)
    from jsonb_to_recordset(allocations) a(partner_id uuid,amount numeric))
    then raise exception 'Invalid expense allocations';
  end if;
  insert into public.financial_vouchers(voucher_type,direction,status,amount,title,category,source_account_id,destination_account_id,
    reason,notes,idempotency_key,created_by,approved_by,approved_at)
    values(direction,direction,'approved',total,p_data->>'title',category,source_id,destination_id,
      p_data->>'reason',p_data->>'notes',request_key,p_actor,p_actor,now()) returning * into voucher;
  for item in select * from jsonb_to_recordset(allocations) a(partner_id uuid,amount numeric) loop
    insert into public.expense_responsibility_allocations(voucher_id,partner_id,allocation_amount)
      values(voucher.id,item.partner_id,item.amount);
    insert into public.partner_ledger_entries(partner_id,voucher_id,entry_type,direction,amount,reason)
      values(item.partner_id,voucher.id,'deduction','debit_to_partner',item.amount,coalesce(voucher.reason,voucher.title));
  end loop;
  return to_jsonb(voucher);
end $$;
revoke all on function public.finance_create_manual_voucher(jsonb,text,uuid) from public, authenticated;
grant execute on function public.finance_create_manual_voucher(jsonb,text,uuid) to service_role;

create or replace function public.finance_post_store_sale() returns trigger
language plpgsql security definer set search_path = public as $$
declare account_id uuid;
begin
  if new.source_type is distinct from 'sale' or new.direction<>'in' then return new; end if;
  select id into account_id from public.finance_accounts where code=public.finance_payment_account_code(new.payment_method) and active;
  if account_id is null then raise exception 'Payment account is unavailable'; end if;
  insert into public.financial_vouchers(voucher_type,direction,status,amount,title,category,payment_method,
    destination_account_id,sale_id,idempotency_key,occurred_at)
    values('income','income','paid',new.amount,new.title,'store_sale',new.payment_method,
      account_id,new.source_id,'store-sale:'||new.source_id,new.occurred_at);
  return new;
end $$;
drop trigger if exists finance_post_store_sale_trigger on public.finance_movements;
create trigger finance_post_store_sale_trigger after insert on public.finance_movements
  for each row execute function public.finance_post_store_sale();

create or replace function public.finance_close_cashbox(
  p_account_id uuid, p_date date, p_counted numeric, p_explanation text, p_resolve_difference boolean, p_actor uuid
) returns jsonb language plpgsql security definer set search_path = public as $$
declare cash public.finance_accounts%rowtype; closing public.finance_cash_closings%rowtype;
  opening numeric; expected numeric; discrepancy numeric; next_status text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Service only'; end if;
  if p_date is null or p_date>(now() at time zone 'Asia/Damascus')::date or p_counted is null or p_counted<0 then
    raise exception 'Invalid cash closing';
  end if;
  select * into cash from public.finance_accounts a where a.id=p_account_id and a.kind='cashbox' and a.active for update;
  if not found then raise exception 'Cashbox is unavailable'; end if;
  select * into closing from public.finance_cash_closings c where c.account_id=cash.id and c.closing_date=p_date for update;
  if closing.status='approved' then
    if closing.actual_cash=p_counted and coalesce(closing.explanation,'')=coalesce(p_explanation,'') then return to_jsonb(closing); end if;
    raise exception 'Cashbox day is closed';
  end if;
  with posted as (
    select (v.occurred_at at time zone 'Asia/Damascus')::date as business_day,
      case when l.line_type='debit' then l.amount else -l.amount end as delta
    from public.financial_transaction_lines l join public.financial_vouchers v on v.id=l.voucher_id
    where l.account_id=cash.id and (v.status in ('approved','partially_paid','paid')
      or (v.status='void' and exists (
        select from public.financial_vouchers reversal where reversal.related_voucher_id=v.id and reversal.voucher_type='adjustment' and reversal.status='approved'
      )))
  )
  select cash.opening_balance+coalesce(sum(delta) filter (where business_day<p_date),0),
    cash.opening_balance+coalesce(sum(delta) filter (where business_day<=p_date),0)
    into opening,expected from posted;
  discrepancy := p_counted-expected;
  if discrepancy<>0 and nullif(trim(p_explanation),'') is null then raise exception 'Explain the cash discrepancy'; end if;
  next_status := case when discrepancy=0 or p_resolve_difference is true then 'approved' else 'discrepancy' end;
  insert into public.finance_cash_closings(account_id,closing_date,opening_cash,expected_cash,actual_cash,difference,explanation,status,created_by,approved_by,approved_at)
    values(cash.id,p_date,opening,expected,p_counted,discrepancy,p_explanation,next_status,p_actor,
      case when next_status='approved' then p_actor end,case when next_status='approved' then now() end)
    on conflict(account_id,closing_date) do update
      set opening_cash=excluded.opening_cash,expected_cash=excluded.expected_cash,actual_cash=excluded.actual_cash,
        difference=excluded.difference,explanation=excluded.explanation,status=excluded.status,approved_by=excluded.approved_by,approved_at=excluded.approved_at
    returning * into closing;
  return to_jsonb(closing);
end $$;
revoke all on function public.finance_close_cashbox(uuid,date,numeric,text,boolean,uuid) from public, authenticated;
grant execute on function public.finance_close_cashbox(uuid,date,numeric,text,boolean,uuid) to service_role;

create table if not exists public.finance_profit_periods (
  id uuid primary key default gen_random_uuid(), period_from date not null, period_to date not null,
  net_profit numeric(14,2) not null, breakdown jsonb not null,
  approved_by uuid references public.profiles(id) on delete set null, approved_at timestamptz not null default now(),
  check(period_to>=period_from), exclude using gist (daterange(period_from,period_to,'[]') with &&)
);
alter table public.finance_profit_periods enable row level security;
alter table public.partner_ledger_entries add column if not exists period_id uuid references public.finance_profit_periods(id) on delete restrict;
create unique index if not exists partner_profit_period_entry_idx
  on public.partner_ledger_entries(period_id,partner_id) where period_id is not null and entry_type='profit_distribution';

create or replace view public.finance_partner_balances as
select p.id,p.name,p.partner_type,p.profile_id,p.active,
  coalesce(sum(case when e.direction='credit_to_partner' then e.amount else -e.amount end)
    filter (where e.entry_type in ('profit_distribution','distribution_paid','deduction')),0) as distribution_due
from public.finance_partners p left join public.partner_ledger_entries e on e.partner_id=p.id
group by p.id;
revoke all on public.finance_partner_balances from public, authenticated;
grant select on public.finance_partner_balances to service_role;

create or replace function public.finance_approve_partner_period(p_from date,p_to date,p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare period public.finance_profit_periods%rowtype; preview jsonb; net numeric(14,2);
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Service only'; end if;
  if p_from is null or p_to is null or p_to<p_from or p_to>=(now() at time zone 'Asia/Damascus')::date then
    raise exception 'Use a completed period';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('finance-profit-periods',0));
  select * into period from public.finance_profit_periods f where f.period_from=p_from and f.period_to=p_to;
  if found then return to_jsonb(period); end if;
  if exists(select from public.finance_profit_periods f where daterange(f.period_from,f.period_to,'[]') && daterange(p_from,p_to,'[]')) then
    raise exception 'Period overlaps an approved distribution';
  end if;
  if exists(select from public.partner_profit_rules r join public.finance_partners p on r.partner_id=p.id
    where r.active and p.active and r.effective_from<=p_to and (r.effective_to is null or r.effective_to>=p_from)
      and (r.effective_from>p_from or (r.effective_to is not null and r.effective_to<p_to))) then
    raise exception 'Partner shares change inside the period';
  end if;
  preview := public.finance_partner_distribution_preview(p_from,p_to);
  if (select coalesce(sum(r.percentage),0)<>100 or count(*)<>count(distinct r.partner_id)
    from jsonb_to_recordset(preview->'partners') r(partner_id uuid,percentage numeric)) then
    raise exception 'Active partner shares must total 100 percent';
  end if;
  net := (preview->>'distributable_net_profit')::numeric;
  if net<=0 then raise exception 'No profit is available to distribute'; end if;
  insert into public.finance_profit_periods(period_from,period_to,net_profit,breakdown,approved_by)
    values(p_from,p_to,net,preview,p_actor) returning * into period;
  with shares as (
    select r.partner_id,net*r.percentage as exact_cents,floor(net*r.percentage) as base_cents
    from jsonb_to_recordset(preview->'partners') r(partner_id uuid,percentage numeric)
  ), counted as (
    select *,row_number() over(order by exact_cents-base_cents desc,partner_id) as position,
      net*100-sum(base_cents) over() as remainder from shares
  ), amounts as (
    select partner_id,(base_cents+case when position<=remainder then 1 else 0 end)/100 as amount from counted
  )
  insert into public.partner_ledger_entries(partner_id,period_id,entry_type,direction,amount,reason)
    select partner_id,period.id,'profit_distribution','credit_to_partner',amount,'Approved profit period'
    from amounts where amount>0;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
    values(p_actor,'approve_partner_period','finance_profit_periods',period.id,jsonb_build_object('from',p_from,'to',p_to,'net',net));
  return to_jsonb(period);
end $$;
revoke all on function public.finance_approve_partner_period(date,date,uuid) from public, authenticated;
grant execute on function public.finance_approve_partner_period(date,date,uuid) to service_role;

create or replace function public.finance_pay_partner_distribution(p_partner uuid,p_account uuid,p_amount numeric,p_key text,p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare voucher public.financial_vouchers%rowtype; request_key text := 'partner-payout:'||p_key;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Service only'; end if;
  if p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) or nullif(p_key,'') is null then raise exception 'Invalid payout'; end if;
  perform pg_advisory_xact_lock(hashtextextended(request_key,0));
  select * into voucher from public.financial_vouchers v where v.idempotency_key=request_key;
  if found then
    if (voucher.partner_id,voucher.source_account_id,voucher.amount) is distinct from (p_partner,p_account,p_amount) then
      raise exception 'Payout key already used for another request';
    end if;
    return to_jsonb(voucher);
  end if;
  perform id from public.finance_partners where id=p_partner and active for no key update;
  if not found then raise exception 'Partner is unavailable'; end if;
  if coalesce((select b.distribution_due from public.finance_partner_balances b where b.id=p_partner),0)<p_amount then
    raise exception 'Payout exceeds partner balance'; end if;
  perform id from public.finance_accounts where id=p_account and active and kind in ('cashbox','bank') for update;
  if not found then raise exception 'Account is unavailable'; end if;
  if exists(select from public.finance_accounts a join public.finance_account_balances b on b.id=a.id
    where a.id=p_account and not a.allow_negative and b.balance<p_amount) then raise exception 'Insufficient account balance'; end if;
  insert into public.financial_vouchers(voucher_type,direction,status,amount,title,category,source_account_id,
    partner_id,idempotency_key,created_by,paid_by,paid_at)
    values('distribution','expense','paid',p_amount,'Partner distribution payout','partner_distribution',p_account,
      p_partner,request_key,p_actor,p_actor,now()) returning * into voucher;
  insert into public.partner_ledger_entries(partner_id,voucher_id,entry_type,direction,amount,reason)
    values(p_partner,voucher.id,'distribution_paid','debit_to_partner',p_amount,'Partner distribution payout');
  return to_jsonb(voucher);
end $$;
revoke all on function public.finance_pay_partner_distribution(uuid,uuid,numeric,text,uuid) from public, authenticated;
grant execute on function public.finance_pay_partner_distribution(uuid,uuid,numeric,text,uuid) to service_role;
