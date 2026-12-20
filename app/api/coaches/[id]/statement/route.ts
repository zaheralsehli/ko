import { isUuid } from "@/lib/api-utils";
import { clubDate, clubMidnight, isCalendarDate, nextCalendarDate } from "@/lib/club-date";
import { POSTED_VOUCHER_STATUSES } from "@/lib/finance-access";
import { canSeeStaff, requireRole } from "@/lib/request-auth";
import { supabaseRest } from "@/lib/supabase-rest";

type Sub = { member_id: string; course_id: string; start_date: string; end_date: string; status: string; amount: number };
type Voucher = { id: string; voucher_number: string; occurred_at: string; amount: number; direction: string; category: string; title: string;
  member_id: string | null; course_id: string | null; payment_method: string | null; destination_account_id: string | null; created_by: string | null };

async function rows<T>(path: string): Promise<T[]> {
  const response = await supabaseRest(path);
  if (!response.ok) throw new Error(`${path.split("?")[0]} ${response.status}`);
  return response.json();
}

/**
 * A coach's own account: their trainees (paid / ending / not renewed / not registered),
 * every payment that came in through them and where it was received, and what they earned.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isUuid(id)) return Response.json({ error: "معرّف غير صالح." }, { status: 400 });
  const auth = await requireRole(request, ["admin", "coach", "investor"]);
  if (auth.response) return auth.response;
  const session = auth.session!;
  if (session.role === "coach" && !canSeeStaff(session, id)) return Response.json({ error: "لا تملك صلاحية هذا الحساب." }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const today = clubDate();
  const from = params.get("from") || `${today.slice(0, 7)}-01`;
  const to = params.get("to") || today;
  if (!isCalendarDate(from) || !isCalendarDate(to) || from > to) return Response.json({ error: "اختر فترة صحيحة." }, { status: 400 });
  try {
    const [[coach], courses, rules] = await Promise.all([
      rows<{ id: string; full_name: string; job_title: string; compensation_type: string; monthly_amount: number; department: string | null; supervises: boolean }>(`staff?select=id,full_name,job_title,compensation_type,monthly_amount,department,supervises&id=eq.${id}&limit=1`),
      rows<{ id: string; name: string; monthly_price: number }>(`courses?select=id,name,monthly_price&coach_id=eq.${id}&order=name.asc`),
      rows<{ percentage: number; course_id: string | null; applies_to_partner_coach: boolean }>(`course_commission_rules?select=percentage,course_id,applies_to_partner_coach&coach_id=eq.${id}&active=is.true&order=effective_from.desc`),
    ]);
    if (!coach) return Response.json({ error: "الكابتن غير موجود." }, { status: 404 });
    const courseIds = courses.map(course => course.id);
    const subs = courseIds.length ? await rows<Sub>(`subscriptions?select=member_id,course_id,start_date,end_date,status,amount&course_id=in.(${courseIds.join(",")})&order=end_date.desc`) : [];
    const members = await rows<{ id: string; full_name: string; member_code: string | null; phone: string | null; avatar_url: string | null; membership_status: string; assigned_coach_id: string | null }>(
      `members?archived_at=is.null&select=id,full_name,member_code,phone,avatar_url,membership_status,assigned_coach_id&assigned_coach_id=eq.${id}&order=full_name.asc&limit=500`);
    const courseName = new Map(courses.map(course => [course.id, course.name]));
    const trainees = members.map(member => {
      const mine = subs.filter(sub => sub.status!=="ملغى" && sub.member_id === member.id);
      const active = mine.find(sub => sub.status === "نشط" && sub.start_date <= today && sub.end_date >= today);
      const latest = active ?? mine[0];
      const daysLeft = active ? Math.round((Date.parse(active.end_date) - Date.parse(today)) / 86_400_000) : null;
      const state = !latest ? "none" : !active ? "expired" : daysLeft !== null && daysLeft <= 5 ? "ending" : "active";
      return { id: member.id, name: member.full_name, code: member.member_code, phone: member.phone, avatar: member.avatar_url, state, daysLeft,
        course: latest ? courseName.get(latest.course_id) ?? null : null, end: latest?.end_date ?? null, fee: latest ? Number(latest.amount) : null };
    });
    const counts = { active: 0, ending: 0, expired: 0, none: 0 } as Record<string, number>;
    for (const trainee of trainees) counts[trainee.state] += 1;

    const start = clubMidnight(from), end = clubMidnight(nextCalendarDate(to));
    const vouchers = await rows<Voucher>(`financial_vouchers?select=id,voucher_number,occurred_at,amount,direction,category,title,member_id,course_id,payment_method,destination_account_id,created_by&coach_id=eq.${id}&status=in.(${POSTED_VOUCHER_STATUSES})&occurred_at=gte.${start}&occurred_at=lt.${end}&order=occurred_at.desc&limit=1000`);
    const accountIds = [...new Set(vouchers.map(v => v.destination_account_id).filter(Boolean))];
    const actorIds = [...new Set(vouchers.map(v => v.created_by).filter(Boolean))];
    const otherMembers = [...new Set(vouchers.map(v => v.member_id).filter((m): m is string => !!m && !members.some(x => x.id === m)))];
    const [accounts, actors, extraMembers, commissions, payouts, salaries] = await Promise.all([
      accountIds.length ? rows<{ id: string; name: string }>(`finance_accounts?select=id,name&id=in.(${accountIds.join(",")})`) : [],
      actorIds.length ? rows<{ id: string; full_name: string }>(`profiles?select=id,full_name&id=in.(${actorIds.join(",")})`) : [],
      otherMembers.length ? rows<{ id: string; full_name: string }>(`members?select=id,full_name&id=in.(${otherMembers.join(",")})`) : [],
      rows<{ accrued_amount: number; paid_amount: number; reversed_amount: number; created_at: string }>(`coach_commission_entries?select=accrued_amount,paid_amount,reversed_amount,created_at&coach_id=eq.${id}`),
      rows<{ amount: number; paid_at: string; method: string; note: string | null }>(`coach_payouts?select=amount,paid_at,method,note&staff_id=eq.${id}&paid_at=gte.${encodeURIComponent(start)}&paid_at=lt.${encodeURIComponent(end)}&order=paid_at.desc`),
      rows<{ salary_month: string; financial_vouchers: { amount: number; occurred_at: string } | null }>(`salary_payments?select=salary_month,financial_vouchers(amount,occurred_at)&employee=eq.${id}&order=salary_month.desc&limit=24`).catch(() => []),
    ]);
    const accountName = new Map(accounts.map(a => [a.id, a.name]));
    const actorName = new Map(actors.map(a => [a.id, a.full_name]));
    const memberName = new Map([...members.map(m => [m.id, m.full_name] as const), ...extraMembers.map(m => [m.id, m.full_name] as const)]);
    const payments = vouchers.map(v => ({
      id: v.id, number: v.voucher_number, at: v.occurred_at, amount: Number(v.amount), direction: v.direction, category: v.category, title: v.title,
      trainee: v.member_id ? memberName.get(v.member_id) ?? null : null, traineeId: v.member_id,
      course: v.course_id ? courseName.get(v.course_id) ?? null : null,
      method: v.payment_method, receivedIn: v.destination_account_id ? accountName.get(v.destination_account_id) ?? null : null,
      receivedBy: v.created_by ? actorName.get(v.created_by) ?? null : null,
    }));
    const collected = payments.filter(p => p.direction === "income").reduce((sum, p) => sum + p.amount, 0);
    const refunded = payments.filter(p => p.direction === "expense").reduce((sum, p) => sum + p.amount, 0);
    const inPeriod = commissions.filter(c => c.created_at >= start && c.created_at < end);
    const earned = inPeriod.reduce((sum, c) => sum + Number(c.accrued_amount) - Number(c.reversed_amount), 0);
    const due = commissions.reduce((sum, c) => sum + Math.max(0, Number(c.accrued_amount) - Number(c.paid_amount) - Number(c.reversed_amount)), 0);
    const rule = rules.find(r => !r.course_id) ?? rules[0];
    const partner=session.role==="admin"||session.role==="investor"||session.supervisor||session.staffId===id ? await supabaseRest("rpc/ko_partner_statement",{
      method:"POST",body:JSON.stringify({p_staff:id,p_start:from,p_end:to})
    }).then(async r=>{if(!r.ok)throw new Error();return r.json();}):null;
    return Response.json({
      partner, coach, period: { from, to }, courses,
      percentage: rule ? Number(rule.percentage) : null,
      trainees, counts,
      money: { collected, refunded, net: collected - refunded, earned, due, paidOut: payouts.reduce((sum, p) => sum + Number(p.amount), 0) },
      payments, payouts,
      salaries: salaries.map(s => ({ month: s.salary_month, amount: Number(s.financial_vouchers?.amount ?? 0), paidAt: s.financial_vouchers?.occurred_at ?? null })),
    });
  } catch (error) {
    console.error("coaches/[id]/statement", error);
    return Response.json({ error: "تعذر تحميل حساب الكابتن." }, { status: 503 });
  }
}
