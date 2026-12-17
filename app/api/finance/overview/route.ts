import { memberCounts, incomeReport, periodForMonth, type MemberState, type TeamRow } from "@/lib/management-report";
import { clubDate, clubMidnight, isCalendarDate, nextCalendarDate } from "@/lib/club-date";
import { POSTED_VOUCHER_STATUSES, voucherScope } from "@/lib/finance-access";
import { requireRole, staffFilter } from "@/lib/request-auth";
import { supabaseRest } from "@/lib/supabase-rest";

type Voucher = {
  id: string; voucher_number: string; voucher_type: string; direction: string; status: string;
  amount: number; currency: string; occurred_at: string; category: string; title: string;
  coach_id?: string|null; department?: string|null; course_id?: string | null; related_voucher_id?: string | null;
  expense_responsibility_allocations?: Array<{ allocation_amount: number; settlement_method: string }>;
};
type Account = { id: string; code: string; name: string; kind: string; balance: number; currency: string };
type Commission = { coach_id:string; staff:{full_name:string}; accrued_amount: number; reversed_amount: number; paid_amount: number };
type Invoice = { total: number; status: string; due_date: string | null; payments?: Array<{ amount: number }> };
type Closing = { id: string; status: string; closing_date: string };

const postedStatuses = new Set(POSTED_VOUCHER_STATUSES.split(","));
const sum = <T,>(rows: T[], getValue: (row: T) => number) => rows.reduce((total, row) => total + Number(getValue(row)), 0);

async function rows<T>(query: string) {
  const pageSize = 500;
  const all: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const response = await supabaseRest(`${query}&limit=${pageSize}&offset=${offset}`);
    if (!response.ok) throw new Error("Finance data is unavailable.");
    const page = await response.json() as T[];
    all.push(...page);
    if (page.length < pageSize) return all;
  }
}

export async function GET(request: Request) {
  const auth = await requireRole(request, ["admin", "coach", "investor"]);
  if (auth.response) return auth.response;
  const session = auth.session!;
  const { searchParams } = new URL(request.url);
  const today = clubDate();
  const to = searchParams.get("to") || today;
  const from = searchParams.get("from") || `${to.slice(0, 7)}-01`;
  if (!isCalendarDate(from) || !isCalendarDate(to) || from > to) {
    return Response.json({ error: "الفترة المحددة غير صالحة." }, { status: 400 });
  }

  const start = clubMidnight(from);
  const end = clubMidnight(nextCalendarDate(to));
  const dateFilter = (column: string) => `&${column}=gte.${start}&${column}=lt.${end}`;
  const fullView = session.role === "admin" || session.role === "investor";
  const dashboard = searchParams.get("dashboard") === "1";
  if (dashboard && !fullView) return Response.json({error:"لصفحة الإدارة فقط."},{status:403});
  if (dashboard && (from.slice(0,7)>today.slice(0,7) || !from.endsWith("-01") || to!==periodForMonth(from.slice(0,7),today).to))
    return Response.json({error:"اختر شهراً حتى الشهر الحالي."},{status:400});
  const commissionScope = fullView ? "" : session.role === "coach" && session.staffId ? staffFilter(session) : null;

  try {
    const scope = await voucherScope(session);
    const [vouchers, accounts, commissions, invoices, closings, payroll, members, team, preview] = await Promise.all([
      scope === null ? [] : rows<Voucher>(`financial_vouchers?select=id,voucher_number,voucher_type,direction,status,amount,currency,occurred_at,category,title,course_id,department,${dashboard ? "coach_id" : "members(full_name)"},related_voucher_id${fullView ? ",expense_responsibility_allocations(allocation_amount,settlement_method)" : ""}${dateFilter("occurred_at")}${scope}&order=occurred_at.desc,id.asc`),
      session.supervisor ? rows<Account>(`department_balances?select=id,code,name,kind,balance,currency&department=eq.${session.department}&order=code.asc`) : fullView ? rows<Account>("finance_account_balances?select=id,code,name,kind,balance,currency&order=code.asc") : [],
      commissionScope === null ? [] : rows<Commission>(`coach_commission_entries?select=coach_id,staff(full_name),accrued_amount,reversed_amount,paid_amount${dateFilter("created_at")}${commissionScope}&order=id.asc`),
      session.supervisor ? rows<Invoice>(`invoices?select=total,status,due_date,payments(amount),courses!inner(coach_id)${staffFilter(session,"courses.coach_id")}${dateFilter("issued_at")}&order=id.asc`) : fullView ? rows<Invoice>(`invoices?select=total,status,due_date,payments(amount)${dateFilter("issued_at")}&order=id.asc`) : [],
      fullView ? rows<Closing>("cash_days?select=id&closed_at=is.null&order=id.asc") : [],
      fullView ? rows<{amount:number}>(`monthly_payroll?select=amount&salary_month=gte.${from}&salary_month=lte.${to}&order=salary_month.asc,employee.asc`) : [],
      dashboard ? rows<MemberState>("members?select=membership_status,renewal_date,resume_on&order=id.asc") : [],
      dashboard ? rows<TeamRow>("staff?select=id,full_name&supervises=eq.false&order=id.asc") : [],
      dashboard ? supabaseRest("rpc/finance_partner_distribution_preview", {
        method:"POST", body:JSON.stringify({p_start:from,p_end:to})
      }).then(async r=>{ if (!r.ok) throw new Error("Partner preview failed"); return r.json(); }) : null,
    ]);
    const posted = vouchers.filter(voucher => postedStatuses.has(voucher.status)
      && !(voucher.voucher_type === "adjustment" && voucher.related_voucher_id));
    const income = posted.filter(v => v.direction === "income" && !["refund", "distribution"].includes(v.voucher_type)
      && !["cash_deposit", "partner_capital"].includes(v.category));
    const refunds = sum(posted.filter(v => v.voucher_type === "refund"), v => v.amount);
    const salaryExpense = sum(payroll, p=>p.amount);
    const expenses = salaryExpense + sum(posted.filter(v => v.direction === "expense" && !["refund", "distribution"].includes(v.voucher_type)
      && !["salary","coach_commission", "partner_distribution", "cash_withdrawal"].includes(v.category)), v => {
      const partnerShare = sum((v.expense_responsibility_allocations ?? [])
        .filter(a => ["deduct_distribution", "partner_receivable"].includes(a.settlement_method)), a => a.allocation_amount);
      return Math.max(0, Number(v.amount) - partnerShare);
    });
    const commissionEarned = sum(commissions, row => Number(row.accrued_amount) - Number(row.reversed_amount));
    const commissionPaid = sum(commissions, row => row.paid_amount);
    const monthlyGross = sum(income, row => row.amount);
    const currentDay = posted.filter(v => clubDate(new Date(v.occurred_at)) === today);
    const unpaid = invoices.filter(i => i.status === "issued");
    const courseTotals = new Map<string, number>();
    for (const row of income) {
      if (row.course_id) courseTotals.set(row.course_id, (courseTotals.get(row.course_id) ?? 0) + Number(row.amount));
    }
    const topCourses = [...courseTotals].map(([courseId, amount]) => ({ courseId, amount }))
      .sort((a, b) => b.amount - a.amount).slice(0, 5);
    const byCoach=new Map<string,{id:string;name:string;earned:number;paid:number;due:number}>();
    for(const c of commissions){
      const item=byCoach.get(c.coach_id)??{id:c.coach_id,name:c.staff.full_name,earned:0,paid:0,due:0};
      item.earned+=Math.round((Number(c.accrued_amount)-Number(c.reversed_amount))*100);
      item.paid+=Math.round(Number(c.paid_amount)*100);
      item.due+=Math.max(0,Math.round((Number(c.accrued_amount)-Number(c.reversed_amount)-Number(c.paid_amount))*100));
      byCoach.set(c.coach_id,item);
    }
    const coachTotals = Array.from(byCoach.values(),c=>({...c,earned:c.earned/100,paid:c.paid/100,due:Math.min(c.due,Math.max(0,c.earned-c.paid))/100}));
    const report = dashboard ? {
      today, counts:memberCounts(members,today),
      ...incomeReport(from,to,income.map(v=>({day:clubDate(new Date(v.occurred_at)),amount:v.amount,coach_id:v.coach_id})),team,coachTotals),
      partners:preview.partners, distributable:preview.distributable_net_profit,
      commissionEarned
    } : undefined;
    return Response.json({
      report, coachTotals,
      comparison: fullView ? ["men","women","office"].map(unit=>{
        const belongs=(v:Voucher)=>(v.department||"office")===unit;
        const gross=sum(income.filter(belongs),v=>v.amount);
        const returned=sum(posted.filter(v=>belongs(v)&&v.voucher_type==="refund"),v=>v.amount);
        const out=sum(posted.filter(v=>belongs(v)&&v.direction==="expense"&&v.voucher_type!=="refund"&&v.voucher_type!=="distribution"&&!["partner_distribution","cash_withdrawal"].includes(v.category)),v=>v.amount);
        return {unit,gross,returned,out,remaining:gross-returned-out};
      }) : undefined,
      viewerRole: session.role, supervisor: session.supervisor, department: session.department, period: { from, to },
      kpis: {
        todayIncome: sum(currentDay.filter(v => v.direction === "income"), v => v.amount),
        todayExpenses: sum(currentDay.filter(v => v.direction === "expense"), v => v.amount),
        actualNet:fullView ? monthlyGross-refunds-commissionEarned-expenses : 0, monthlyGross, refunds, salaryExpense, operatingExpenses: expenses, coachCommissionsPaid: commissionPaid,
        coachCommissionsDue: Math.max(0, commissionEarned - commissionPaid),
        coachCommissionOverpaid: Math.max(0, commissionPaid - commissionEarned),
        totalExpenses: fullView ? refunds + expenses + commissionEarned : 0,
        netProfit: fullView ? monthlyGross - refunds - commissionEarned - expenses : 0,
        distributableNetProfit: fullView ? Math.max(0, monthlyGross - refunds - commissionEarned - expenses) : 0,
        cashbox: sum(accounts.filter(a => a.kind === "cashbox"), a => a.balance),
        bank: sum(accounts.filter(a => a.kind === "bank"), a => a.balance),
        netCashFlow: sum(posted, v => v.direction === "income" ? Number(v.amount) : v.direction === "expense" ? -Number(v.amount) : 0),
        unclosedCashSessions: closings.length,
        outstandingInvoices: sum(unpaid, i => Math.max(0, Number(i.total) - sum(i.payments ?? [], p => p.amount))),
        overdueInvoices: unpaid.filter(i => i.due_date && i.due_date < today).length,
      },
      ...(dashboard ? {} : {accounts, closings, recent: vouchers.slice(0, 12), topCourses}),
      pendingApprovals: vouchers.filter(v => v.status === "pending_approval").length,
    });
  } catch {
    return Response.json({ error: "تعذر تحميل البيانات المالية. تحقق من إعداد قاعدة البيانات." }, { status: 503 });
  }
}
