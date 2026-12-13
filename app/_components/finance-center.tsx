"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AdminShell, EmptyState, ErrorState, LoadingState, money, StatusBadge } from "@/app/_components/admin-shell";
import { DailyDesk } from "./daily-desk";
import { ExpenseReport } from "./expense-report";
import { CoachPayoutForm, FinanceEntryForm, PartnerFinance, type FinanceAccount, type FinancePartner } from "@/app/_components/finance-entry-forms";
import { clubDate,clubWeek } from "@/lib/club-date";

type Voucher = {
  members?:{full_name:string}|null;
  id: string; voucher_number: string; voucher_type: string; direction: string; status: string;
  amount: number; occurred_at: string; title: string; category: string;
};
type FinanceData = {
  coachTotals?:Array<{id:string;name:string;earned:number;paid:number;due:number}>;
  comparison?:Array<{unit:string;gross:number;returned:number;out:number;remaining:number}>;
  supervisor?: boolean; department?: string; viewerRole: string; transactions?: Voucher[]; recent?: Voucher[];
  accounts?: FinanceAccount[]; partners?: FinancePartner[]; kpis?: Record<string, number>; pendingApprovals?: number;
};
const sections = [
  ["", "نظرة مالية"], ["transactions", "القيود اليومية"], ["cashboxes", "الصناديق والبنك"],
  ["courses", "مالية الدورات"], ["coaches", "مستحقات الكباتن"], ["partners", "حسابات الشركاء"],
  ["reports", "التقارير"], ["settings", "إعدادات القواعد"],
] as const;
const labels: Record<string, string> = {
  income: "إيراد", expense: "مصروف", transfer: "تحويل", payment: "دفعة", distribution: "توزيع",
  refund: "استرداد", adjustment: "تسوية", approved: "معتمد", paid: "مدفوع", pending_approval: "بانتظار الاعتماد",
  partially_paid: "مدفوع جزئيًا", draft: "مسودة", void: "ملغى",
  salary: "راتب", cash_deposit: "إيداع", cash_withdrawal: "سحب", other_income: "قبض", operating_expense: "مصروف تشغيلي",
};
const financeMetrics = [
  ["إيراد الفترة", "monthlyGross"], ["استردادات", "refunds"], ["عمولات الكباتن المستحقة", "coachCommissionsDue"],
  ["الرواتب المستحقة للفترة", "salaryExpense"], ["التشغيل شامل الرواتب", "operatingExpenses"], ["صافي الربح القابل للتوزيع", "distributableNetProfit"], ["الصندوق", "cashbox"],
  ["البنك والمحفظة", "bank"], ["فواتير معلقة", "outstandingInvoices"],
];
const coachMetrics = [["العمولة المستحقة", "coachCommissionsDue"], ["العمولة المدفوعة", "coachCommissionsPaid"]];

function exportCsv(rows: Voucher[]) {
  const csv = (value: unknown) => {
    const text = String(value);
    return `"${(/^[=+\-@\t\r]/.test(text) ? "'" + text : text).replaceAll('"', '""')}"`;
  };
  const content = ["المتدرب,رقم القسيمة,التاريخ,البيان,التصنيف,الحالة,المبلغ بالليرة الجديدة", ...rows.map(row =>
    [row.members?.full_name||"",row.voucher_number, row.occurred_at, row.title, labels[row.category] || row.category, labels[row.status] || row.status, row.amount].map(csv).join(",")
  )].join("\n");
  const url = URL.createObjectURL(new Blob(["\ufeff", content], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "ko-finance.csv";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function VoucherTable({ rows }: { rows: Voucher[] }) {
  if (!rows.length) return <EmptyState title="لا توجد قيود" detail="ستظهر القيود والدفعات هنا." />;
  return <div className="data-table finance-table card-table">
    <table><thead><tr><th>المتدرب والسند</th><th>البيان</th><th>النوع</th><th>التاريخ</th><th>الحالة</th><th>المبلغ</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <td data-label="المتدرب والسند"><b>{row.members?.full_name||"—"}</b><br/><Link href={`/dashboard/finance/vouchers/${row.id}`}>{row.voucher_number}</Link></td>
        <td data-label="البيان"><b>{row.title}</b><small>{labels[row.category] || row.category}</small></td>
        <td data-label="النوع">{labels[row.voucher_type] || row.voucher_type}</td>
        <td data-label="التاريخ">{new Date(row.occurred_at).toLocaleDateString("ar-SY", { timeZone: "Asia/Damascus" })}</td>
        <td data-label="الحالة"><StatusBadge>{labels[row.status] || row.status}</StatusBadge></td>
        <td data-label="المبلغ" className={row.direction === "income" ? "green-text" : row.direction === "expense" ? "orange-text" : ""}>
          {row.direction === "income" ? "+" : row.direction === "expense" ? "−" : ""}{money(row.amount)}
        </td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function AccountBalances({ accounts }: { accounts: FinanceAccount[] }) {
  return accounts.map(account => <div className="finance-account" key={account.id}>
    <span>{account.name}<small>{account.code}</small></span><b>{money(account.balance ?? 0)}</b>
  </div>);
}

export function FinanceCenter({ section = "" }: { section?: string }) {
  const [data, setData] = useState<FinanceData | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState(() => `${clubDate().slice(0, 7)}-01`);
  const [to, setTo] = useState(() => clubDate());
  const [revision, setRevision] = useState(0);
  const table = section === "transactions";
  const endpoint = table ? `/api/finance/transactions?q=${encodeURIComponent(q)}` : `/api/finance/overview?from=${from}&to=${to}`;
  const refresh = () => setRevision(value => value + 1);
  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { signal: controller.signal }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setData(result);
      setError("");
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message || "تعذر تحميل البيانات المالية.");
    });
    return () => controller.abort();
  }, [endpoint, revision]);

  const admin = data?.viewerRole === "admin";
  const coach = data?.viewerRole === "coach";
  const overview = data?.kpis ?? {};
  const accounts = data?.accounts ?? [];
  const rows = (table ? data?.transactions : data?.recent) ?? [];
  const fullView = admin || data?.viewerRole === "investor";
  const supervisor = data?.supervisor === true;
  const openingMetrics = supervisor ? financeMetrics.filter(([, key]) => !["salaryExpense","distributableNetProfit"].includes(key)) : fullView ? financeMetrics : coach ? coachMetrics : [];
  const title = sections.find(([path]) => path === section)?.[1] || "مركز المالية";

  return <AdminShell active="/dashboard/finance" title={supervisor ? title + (data?.department === "women" ? " · قسم النساء" : " · قسم الرجال") : title}>
    <nav className="finance-nav" aria-label="تنقل المالية">{sections.filter(([path]) => fullView || !["partners","settings"].includes(path)).map(([path, label]) =>
      <Link key={path} className={section === path ? "active" : ""} aria-current={section === path ? "page" : undefined}
        href={path ? `/dashboard/finance/${path}` : "/dashboard/finance"}>{label}</Link>
    )}</nav>
    <div className="finance-filters">
      {table ? <input value={q} onChange={event => setQ(event.target.value)} aria-label="بحث بالقيود" placeholder="بحث باسم المتدرب أو رقم السند أو البيان" />
        : <><label>من<input type="date" value={from} onChange={event => setFrom(event.target.value)} /></label>
          <label>إلى<input type="date" value={to} onChange={event => setTo(event.target.value)} /></label>
          <button className="secondary-button" onClick={() => { const today = clubDate(); setFrom(`${today.slice(0, 7)}-01`); setTo(today); }}>هذا الشهر</button>
          {["هذا الأسبوع","الأسبوع السابق"].map((label,i)=><button key={label} className="secondary-button" onClick={()=>{
            const range=clubWeek(clubDate(),-i);
            setFrom(range.start);setTo(range.end);
          }}>{label}</button>)}</>}
      {(table || section === "reports") && <button className="secondary-button" onClick={() => exportCsv(rows)} disabled={!rows.length}>تنزيل القيود كجدول (إكسل)</button>}
      <button className="secondary-button" onClick={() => window.print()}>طباعة أو حفظ كملف</button>
    </div>
    {error ? <ErrorState message={error} /> : !data ? <LoadingState /> : table ? <>
      {(admin || supervisor) && <FinanceEntryForm supervisor={supervisor} accounts={accounts} partners={data.partners ?? []} onSaved={refresh} />}
      {fullView && <DailyDesk admin={admin} accounts={accounts} payroll refresh={refresh} revision={revision}/>}
      <article className="panel table-card"><VoucherTable rows={rows} /></article>
    </> : section === "" ? <>
      {openingMetrics.length > 0 && <section className="finance-kpis">{openingMetrics.map(([label, key]) =>
        <article className="finance-kpi" key={key}><small>{label}</small><strong>{money(overview[key] || 0)}</strong></article>
      )}</section>}
      {fullView&&data.comparison&&<article className="panel">
        <div className="panel-heading"><h2>مقارنة الأقسام</h2><Link href="/dashboard/finance/cashboxes">الجرد والاستلام</Link></div>
        <p>نتيجة النادي بعد الرواتب والعمولات المستحقة · <strong>{money(overview.actualNet||0)}</strong></p>
        <div className="finance-mini-grid">{data.comparison.map(item=><span key={item.unit}>
          <b>{item.unit==="men"?"الشباب":item.unit==="women"?"النساء":"الإدارة والمشترك"}</b>
          الإيرادات {money(item.gross)}<br/>الاستردادات {money(item.returned)}<br/>المصروفات المدفوعة {money(item.out)}
          <b>صافي الحركة {money(item.remaining)}</b>
        </span>)}</div>
        <small>صافي الحركة حسب تاريخ القبض والصرف. تُحتسب الرواتب في نتيجة النادي حسب شهر الاستحقاق، ولا يدخل تسليم الصندوق ضمن الإيرادات.</small>
      </article>}
      <section className="finance-two">
        <article className="panel"><div className="panel-heading"><h2>أحدث القيود</h2><Link href="/dashboard/finance/transactions">كل القيود ←</Link></div><VoucherTable rows={rows} /></article>
        {supervisor && <article className="panel"><h2>أرصدة القسم</h2><AccountBalances accounts={accounts} /></article>}
        {fullView && <article className="panel"><h2>تنبيهات التسوية</h2>
          <div className="finance-alert-list">
            <span><b>{overview.unclosedCashSessions || 0}</b> جلسات نقدية غير مقفلة</span>
            <span><b>{data.pendingApprovals || 0}</b> قيود بانتظار الاعتماد</span>
            <span><b>{overview.overdueInvoices || 0}</b> فواتير متأخرة</span>
          </div><h3>الأرصدة حسب الحساب</h3><AccountBalances accounts={accounts} />
        </article>}
      </section>
    </> : <section className="finance-module">
      <article className="panel">
        <h2>{title}</h2>
        {section === "partners" && <p className="finance-formula">يُحسب صافي الربح بعد طرح الاستردادات وعمولات الكباتن والرواتب المستحقة ومصروفات التشغيل من إجمالي الدخل.</p>}
        {section === "settings" && <p>العمولة الافتراضية 50٪ من مبلغ الدفعة. نسبة العمولة تُحفظ عند تسجيلها.</p>}
        {section === "cashboxes" && <AccountBalances accounts={accounts} />}
      </article>
      {(fullView || coach) && <article className="panel"><h2>ملخص الفترة</h2><div className="finance-mini-grid">
        {fullView && <span>صافي قابل للتوزيع<b>{money(overview.distributableNetProfit || 0)}</b></span>}
        <span>عمولات مستحقة<b>{money(overview.coachCommissionsDue || 0)}</b></span>
        <span>عمولات مدفوعة<b>{money(overview.coachCommissionsPaid || 0)}</b></span>
        {!!overview.coachCommissionOverpaid && <span>زيادة صُرفت قبل الاسترداد<b>{money(overview.coachCommissionOverpaid)}</b></span>}
      </div></article>}
      {section==="coaches"&&<article className="panel full">
        <h2>عمولات الفترة · {from} — {to}</h2>
        <p>الأسبوع من السبت للجمعة. المدفوع هو ما صُرف من عمولات الفترة المحددة حتى الآن.</p>
        {!data.coachTotals?.length&&<p>لا توجد عمولات في الفترة المختارة.</p>}
        {data.coachTotals?.map(c=><div className="finance-account" key={c.id}><span>{c.name}<small>المكتسب {money(c.earned)} · المدفوع {money(c.paid)}</small></span><b>المتبقي {money(c.due)}</b></div>)}
      </article>}
      {section === "coaches" && admin && <CoachPayoutForm key={from+to} from={from} to={to} totals={data.coachTotals||[]} accounts={accounts.filter(a => ["cashbox", "bank"].includes(a.kind))} onSaved={refresh} />}
      {section === "cashboxes" && (fullView || supervisor) && <DailyDesk admin={admin} accounts={accounts} payroll={false} refresh={refresh} revision={revision} />}
      {section === "partners" && (admin || data.viewerRole === "investor") && <PartnerFinance from={from} to={to}
        accounts={accounts.filter(a => ["cashbox", "bank"].includes(a.kind))} onSaved={refresh} />}
      {section === "reports" && (fullView || supervisor) && <ExpenseReport from={from} to={to} admin={admin} revision={revision} />}
      {["courses", "coaches", "partners", "reports"].includes(section) && <article className="panel full"><h2>أحدث القيود</h2><VoucherTable rows={rows} /></article>}
    </section>}
  </AdminShell>;
}
