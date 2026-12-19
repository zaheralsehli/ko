# KO rollout

Keep the live server and demo databases separate. Apply renew-offer.sql and wa-delivery.sql only after the previous KO migrations including coach-transfer.sql. Test on a clone first. Prices belong in courses.monthly_price in new SYP. A saved percentage is a suggested discount, applied only on the next submitted renewal. A waiver has a closed zero invoice and no payment.

## WhatsApp worker

Keep disabled on demo. Before use, provision a dedicated production database login with execute on ko_wa_claim (invoker rights require SELECT on members, payments, invoices, ko_wa_consent and SELECT/INSERT/UPDATE on ko_wa_dispatch plus appropriate RLS policies). Keep credentials outside Git. Set PGHOST, PGPORT, PGDATABASE, PGUSER and PGPASSFILE. Run node ops/whatsapp.mjs every five minutes from the release directory after approval.
Set KO_WA_VERSION, KO_WA_PHONE_ID, KO_WA_TOKEN, KO_WA_RECEIPT, KO_WA_RENEW, KO_WA_LANGUAGE and enable only via KO_WA_ENABLED=yes. Use approved templates with positional body parameters. Receipt order is name, payment reference, Damascus date, amount in new SYP, payment method. Reminder order is name and renewal date.
Only enroll opted-in members by recording the exact WhatsApp number, member and recording staff profile in ko_wa_consent. Delete the consent row on withdrawal. A changed number requires new consent. Receipts cover the past 24 hours after consent. Reminders run from 10 through 18 Damascus time once per expiration during the last three days or due date. Rows left in review need manual investigation before any retry. Accepted means provider acceptance only.

## Retention

Install ops/ko-demo-retention.py as root-owned /usr/local/sbin/ko-demo-retention. Dry run without arguments. The daily timer runs --apply after the backup, retaining the current and two preceding releases. Archives exclude rebuildable node_modules and .next. Restore only with the matching database and uploads snapshot.
