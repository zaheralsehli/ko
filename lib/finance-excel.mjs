import { download } from "./xlsx.mjs";
const sheet=(name,headers,rows)=>({name,headers,rows});
const labels = {
  men:"الشباب", women:"النساء", office:"الإدارة والمشترك", income:"إيراد",expense:"مصروف",transfer:"تحويل",
  refund:"استرداد",distribution:"توزيع",payment:"دفعة",adjustment:"تسوية",approved:"معتمد",paid:"مدفوع",
  draft:"مسودة",void:"ملغى",pending_approval:"بانتظار الاعتماد",partially_paid:"مدفوع جزئياً",
  salary:"راتب",cash_deposit:"إيداع",cash_withdrawal:"سحب",other_income:"قبض",operating_expense:"مصروف تشغيلي",
  subscriptions:"اشتراكات",coach_commission:"عمولة كابتن",partner_distribution:"توزيع شركاء"
};
const label=k=>Object.hasOwn(labels,k)?labels[k]:k;
const full=s=>["admin","investor"].includes(s.role);
const scope=s=>full(s)?"النادي":s.supervisor?label(s.department):"حساب الكابتن";
const damascus=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Damascus",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"});
export function ledger(vouchers){
  return sheet("القيود",["رقم السند","التاريخ بتوقيت دمشق","المتدرب","البيان","النوع","التصنيف","الحالة","الاتجاه","المبلغ"],
    vouchers.map(v=>[v.voucher_number,damascus.format(new Date(v.occurred_at)),v.members?.full_name,v.title,
      label(v.voucher_type),label(v.category),label(v.status),label(v.direction),Number(v.amount)]));
}
export function transactionsFile(session,vouchers,q){
  return download([ledger(vouchers)],scope(session)+(q?" • بحث "+q:" • كل القيود"),"ledger");
}
export function financeSheets(session,data,vouchers){
  const k=data.kpis, r=data.report;
  const summary=full(session)||session.supervisor ? [
    ["إيراد الفترة",k.monthlyGross],["الاستردادات",k.refunds],["التشغيل شامل الرواتب",k.operatingExpenses],
    ["الفواتير المعلقة",k.outstandingInvoices]
  ]:[];
  summary.push(["العمولة المستحقة",k.coachCommissionsDue],["العمولة المدفوعة",k.coachCommissionsPaid]);
  if(full(session)) summary.push(["الرواتب المستحقة",k.salaryExpense],["إجمالي التكاليف والاستردادات",k.totalExpenses],
    ["صافي الربح",k.netProfit],["المتاح للتوزيع",Number(r?.distributable??k.distributableNetProfit)]);
  const sheets=[sheet("الملخص",["المؤشر","القيمة"],summary)];
  if(full(session)) sheets.push(sheet("الأقسام",["القسم","الإيرادات","الاستردادات","المصروفات المدفوعة","صافي الحركة"],
    data.comparison.map(d=>[label(d.unit),d.gross,d.returned,d.out,d.remaining])));
  if(full(session)&&r){
    sheets.push(sheet("حصص الشركاء المتوقعة",["الشريك","النسبة ٪","الحصة المتوقعة"],r.partners.map(p=>[p.name,Number(p.percentage),Number(p.entitlement)])),
      sheet("إيرادات الشهر",["من يوم","حتى يوم","الإيراد"],r.buckets.map(b=>[b.start,b.end,b.gross])),
      sheet("الكباتن",["الكابتن","الإيراد","العمولة","المدفوع","الباقي"],r.coaches.map(c=>[c.name,c.gross,c.earned,c.paid,c.due])));
  } else {
    sheets.push(sheet("العمولات",["الكابتن","العمولة","المدفوع","الباقي"],data.coachTotals.map(c=>[c.name,c.earned,c.paid,c.due])),ledger(vouchers));
  }
  return sheets;
}
export function financeFile(session,data,vouchers){
  const {from,to}=data.period;
  return download(financeSheets(session,data,vouchers),scope(session)+" • "+from+" — "+to,(data.report?"management":"finance")+"-"+from+"-"+to);
}
export function expenseFile(session,rows,months,from,to){
  const fields=full(session)?["الشباب","النساء","النادي"]:[];
  const details=rows.map(r=>[r.name,r.count,r.total,...(full(session)?[r.men,r.women,r.club]:[]),...months.map(m=>r.months[m]??0)]);
  const headers=["التصنيف","عدد السندات","الإجمالي",...fields,...months];
  const totals=headers.map((_,i)=>i?details.reduce((sum,row)=>sum+row[i],0):"الإجمالي");
  return download([sheet("المصروفات",headers,[...details,totals])],scope(session)+" • "+from+" — "+to,"expenses-"+from+"-"+to);
}
