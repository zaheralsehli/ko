-- Disposable restored database only. Do not close a real reporting period.
begin;
set local request.jwt.claim.role='service_role';
set local request.jwt.claims='{"role":"service_role"}';
do $test$
declare m date:=(date_trunc('month',now() at time zone 'Asia/Damascus')-interval '1 month')::date;
 admin_id uuid; investor uuid; mid uuid; course courses%rowtype; a jsonb; rev bigint; inv uuid;
begin
 select id into strict admin_id from profiles where active and role='admin' limit 1;
 select id into strict investor from profiles where active and role='investor' limit 1;
 select * into strict course from courses where monthly_price>0 and status='نشط' and coach_id is not null limit 1;
 insert into members(full_name,member_code,assigned_coach_id,membership_status,monthly_fee,plan_name,training_schedule)
 values('Month check','QA-MONTH',course.coach_id,'مبدئي',0,'test','test') returning id into mid;
 a:=renew_membership(mid,course.id,current_date+30,1000,false,'نقدي','month-1');
 inv:=(a->>'invoice_id')::uuid;
 update invoices set issued_at=m+interval '2 days' where id=inv;
 begin perform ko_month_change(m,true,investor,'',0); raise exception 'investor succeeded';exception when others then if sqlerrm<>'Denied' then raise;end if;end;
 begin perform ko_month_change((m+interval '1 month')::date,true,admin_id,'',0); raise exception 'current accepted';exception when others then if sqlerrm<>'Incomplete month' then raise;end if;end;
 insert into cash_days(unit,business_day,opened_by,opening) values('office',m,admin_id,0);
 begin perform ko_month_change(m,true,admin_id,'',0); raise exception 'open cash accepted';exception when others then if sqlerrm<>'Cash pending' then raise;end if;end;
 delete from cash_days where business_day=m;
 insert into financial_vouchers(voucher_type,direction,status,amount,title,category,payment_method,occurred_at)
 values('expense','expense','pending_approval',10,'test','operating_expense','نقدي',m+interval '2 days');
 begin perform ko_month_change(m,true,admin_id,'',0); raise exception 'pending accepted';exception when others then if sqlerrm<>'Approval pending' then raise;end if;end;
 update financial_vouchers set status='void' where status='pending_approval' and title='test';
 rev:=ko_month_change(m,true,admin_id,'',0);
 begin update financial_vouchers set amount=12 where title='test' and status='void';raise exception 'closed voucher changed';exception when others then if sqlerrm<>'Month closed' then raise;end if;end;
 begin update invoices set total=900 where id=inv;raise exception 'update accepted';exception when others then if sqlerrm<>'Month closed' then raise;end if;end;
 begin update invoices set issued_at=now() where id=inv;raise exception 'moved date';exception when others then if sqlerrm<>'Month closed' then raise;end if;end;
 begin delete from invoices where id=inv;raise exception 'deleted';exception when others then if sqlerrm<>'Month closed' then raise;end if;end;
 begin insert into cash_days(unit,business_day,opened_by,opening) values('office',m,admin_id,0);raise exception 'backdated';exception when others then if sqlerrm<>'Month closed' then raise;end if;end;
 begin perform ko_month_change(m,false,admin_id,'',rev);raise exception 'missing reason';exception when others then if sqlerrm<>'Reason required' then raise;end if;end;
 begin perform ko_month_change(m,false,admin_id,'test',0);raise exception 'stale';exception when others then if sqlerrm<>'Month changed' then raise;end if;end;
 perform finance_record_invoice_payment(inv,mid,1000,'نقدي','month-payment',admin_id);
 assert (select status from invoices where id=inv)='paid';
 begin update payments set paid_at=((m+interval '1 month')::date::timestamp at time zone 'Asia/Damascus') - interval '1 minute' where invoice_id=inv;raise exception 'date moved';exception when others then if sqlerrm<>'Month closed' then raise;end if;end;
 rev:=ko_month_change(m,false,admin_id,'correction',rev);
 update invoices set title='corrected' where id=inv;
 rev:=ko_month_change(m,true,admin_id,'',rev);
 assert (select count(*) from ko_month_events where period=m)=3;
end $test$;
rollback;
