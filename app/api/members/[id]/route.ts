import { isUuid } from "@/lib/api-utils";
import { requireRole, canSeeStaff, staffFilter } from "@/lib/request-auth";
import { supabaseRest } from "@/lib/supabase-rest";
import { toMinorUnits } from "@/lib/payment-amount";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params; if (!isUuid(id)) return Response.json({ error: "معرّف المتدرب غير صالح." }, { status: 400 });
  const auth = await requireRole(request, ["admin", "coach", "customer"]); if (auth.response) return auth.response;
  try {
    const memberResponse = await supabaseRest(`members?select=*,assigned_coach:staff!members_assigned_coach_id_fkey(id,full_name,staff_code,phone,specialties)&id=eq.${id}&limit=1`); if (!memberResponse.ok) throw new Error();
    const [member] = await memberResponse.json() as Array<Record<string, unknown>>; if (!member) return Response.json({ error: "المتدرب غير موجود." }, { status: 404 });
    if (auth.session?.role === "customer" && auth.session.memberId !== id) return Response.json({ error: "لا تملك صلاحية هذا الملف." }, { status: 403 });
    if (auth.session?.role === "coach" && !canSeeStaff(auth.session, member.assigned_coach_id)) return Response.json({ error: "هذا المتدرب غير مخصص لك." }, { status: 403 });
    const role = auth.session!.role;
    const supervisor = auth.session!.supervisor;
    const billingJoin = supervisor ? ",courses!inner(coach_id)" : "";
    const courseJoin = role === "coach" ? "courses!inner" : "courses";
    const courseFilter = staffFilter(auth.session!, "courses.coach_id");
    const noteFilter = role === "coach" ? `${staffFilter(auth.session!)}&visibility=eq.coach` : "";
    const [subscriptions, payments, invoices, attendance, progress, measurements, notes] = await Promise.all([
      supabaseRest(`subscriptions?select=*,${courseJoin}(id,name,course_code,monthly_price,schedule)&member_id=eq.${id}${courseFilter}&order=end_date.desc,created_at.desc,id.asc`),
      role === "coach" && !supervisor ? Response.json([]) : supabaseRest(`payments?select=*${billingJoin}&member_id=eq.${id}${courseFilter}&order=paid_at.desc`),
      role === "coach" && !supervisor ? Response.json([]) : supabaseRest(`invoices?select=*,billing_owner:staff!invoices_billing_coach_id_fkey(full_name)${billingJoin}&member_id=eq.${id}${courseFilter}&order=issued_at.desc`),
      supabaseRest(`attendance?select=*,${courseJoin}(name)&member_id=eq.${id}${courseFilter}&order=attended_at.desc&limit=50`),
      supabaseRest(`progress_logs?select=*&member_id=eq.${id}&order=logged_at.desc`),
      supabaseRest(`measurements?select=*&member_id=eq.${id}&order=measured_at.desc`),
      role === "customer" ? Response.json([]) : supabaseRest(`member_notes?select=*,staff(full_name)&member_id=eq.${id}${noteFilter}&order=created_at.desc`),
    ]);
    const parse = async (response: Response) => response.ok ? response.json() : [];
    const [subscriptionRows,paymentRows,invoiceRows,attendanceRows,progressRows,measurementRows,noteRows] = await Promise.all([subscriptions,payments,invoices,attendance,progress,measurements,notes].map(parse));
    const canManageBilling = supervisor || auth.session?.role === "admin";
    if(member.archived_at&&!canManageBilling)return Response.json({error:"ملف مؤرشف"},{status:403});
    const transfers = canManageBilling && member.assigned_coach_id
      ? await supabaseRest(`ko_coach_transfers?select=to_course&member_id=eq.${id}&order=transferred_at.desc&limit=1`).then(async r=>{
        if(!r.ok)throw new Error();
        return r.json() as Promise<{to_course:string}[]>;
      }) : [];
    const assigned = supervisor || transfers.length ? `&coach_id=eq.${member.assigned_coach_id}` : "";
    const courses = canManageBilling ? await supabaseRest(`courses?select=id,name,coach_id,schedule,monthly_price${assigned}&status=eq.%D9%86%D8%B4%D8%B7&order=name.asc`).then(async response => {
      if (!response.ok) throw new Error();
      return response.json();
    }) : [];
    if (transfers.length) courses.sort((a:{id:string},b:{id:string})=>
      Number(b.id===transfers[0].to_course)-Number(a.id===transfers[0].to_course));
    const invoiceBalances = new Map<string, number>();
    for (const payment of paymentRows) {
      if (payment.invoice_id) invoiceBalances.set(payment.invoice_id, (invoiceBalances.get(payment.invoice_id) ?? 0) + toMinorUnits(payment.amount));
    }
    return Response.json({
      member, subscriptions: subscriptionRows, payments: paymentRows,
      invoices: invoiceRows.map((invoice: { id: string; total: number; status: string }) => ({
        ...invoice,
        amountDue: invoice.status === "issued" ? Math.max(0, toMinorUnits(invoice.total) - (invoiceBalances.get(invoice.id) ?? 0)) / 100 : 0,
      })),
      attendance: attendanceRows, progress: progressRows, measurements: measurementRows, notes: noteRows,
      isAdmin:role==="admin", canManageBilling, canTrack: role === "admin" || (role === "coach" && !auth.session!.supervisor), courses,
    });
  } catch { return Response.json({ error: "تعذر تحميل ملف المتدرب." }, { status: 503 }); }
}
