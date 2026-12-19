import { isUuid } from "@/lib/api-utils";
import { audit, amount, text } from "@/lib/api-utils";
import { requireRole, canSeeStaff, staffFilter } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params; if (!isUuid(id)) return Response.json({ error: "معرّف الدورة غير صالح." }, { status: 400 });
  const auth = await requireRole(request, ["admin", "coach", "customer"]); if (auth.response) return auth.response;
  try {
    const session = auth.session!;
    const customer = session.role === "customer";
    const fields = customer
      ? "id,name,category,level,short_description,full_description,schedule,monthly_price,status,staff(id,full_name,specialties)"
      : "*,staff(id,full_name,staff_code,phone,specialties)";
    const courseResponse = await supabaseRest(`courses?select=${fields}&id=eq.${id}&limit=1`);
    if (!courseResponse.ok) throw new Error();
    const [course] = await courseResponse.json() as Array<Record<string, unknown>>;
    if (!course) return Response.json({ error: "الدورة غير موجودة." }, { status: 404 });
    if (session.role === "coach" && !canSeeStaff(session, course.coach_id)) {
      return Response.json({ error: "لا تملك صلاحية هذه الدورة." }, { status: 403 });
    }

    const memberFilter = customer && session.memberId ? `&member_id=eq.${session.memberId}` : "";
    const subscriptionFields = customer ? "id,member_id,start_date,end_date,status,amount" : `*,members!inner(id,member_code,full_name,phone,avatar_url)`;
    const subscriptions = customer && !session.memberId ? [] : await supabaseRest(
      `subscriptions?select=${subscriptionFields}${customer?"":"&members.archived_at=is.null"}&status=neq.${encodeURIComponent("ملغى")}${staffFilter(session,"members.assigned_coach_id")}&course_id=eq.${id}${memberFilter}&order=end_date.desc`
    ).then(async response => {
      if (!response.ok) throw new Error();
      return await response.json() as Array<{ member_id: string; status: string; amount: number }>;
    });
    const subscriptionRows = customer ? subscriptions.filter(row => row.member_id === session.memberId) : subscriptions;
    if (customer && course.status !== "نشط" && !subscriptionRows.length) {
      return Response.json({ error: "الدورة غير موجودة." }, { status: 404 });
    }
    const parse = async (response: Response) => {
      if (!response.ok) throw new Error();
      return response.json();
    };
    const sessionFields = customer ? "id,day_of_week,start_time,end_time" : "*";
    const [sessionRows, attendanceRows] = await Promise.all([
      supabaseRest(`course_sessions?select=${sessionFields}&course_id=eq.${id}&order=day_of_week.asc,start_time.asc`).then(parse),
      customer && !subscriptionRows.length ? [] : supabaseRest(
        `attendance?select=id,status,attended_at,member_id${session.staffScope ? ",members!inner(id)" : ""}${staffFilter(session,"members.assigned_coach_id")}&course_id=eq.${id}${memberFilter}&order=attended_at.desc&limit=300`
      ).then(parse),
    ]);
    // Training rosters move; collections stay with the billed course.
    let cents = 0;
    if (!customer) {
      for (let offset=0; ; offset+=500) {
        const page = await supabaseRest(`payments?select=amount,refunded_amount&course_id=eq.${id}${staffFilter(session)}&order=id.asc&limit=500&offset=${offset}`).then(parse);
        for (const payment of page) cents += Math.round(Number(payment.amount)*100) - Math.round(Number(payment.refunded_amount || 0)*100);
        if (page.length < 500) break;
      }
    }
    const revenue = cents / 100;
    const coaches = session.role === "admin" ? await supabaseRest(`staff?select=id,full_name&employment_status=eq.${encodeURIComponent("نشط")}&order=full_name.asc`).then(parse) : [];
    return Response.json({ course, sessions: sessionRows, subscriptions: subscriptionRows, attendance: attendanceRows, revenue,
      canManage: session.role === "admin", canTrack: session.role === "admin" || (session.role === "coach" && !session.supervisor), coaches,
    });
  } catch { return Response.json({ error: "تعذر تحميل تفاصيل الدورة." }, { status: 503 }); }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, ["admin"]); if (auth.response) return auth.response;
  const { id } = await context.params; if (!isUuid(id)) return Response.json({ error: "معرّف الدورة غير صالح." }, { status: 400 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const payload: Record<string, unknown> = {};
  const fields = ["name", "category", "short_description", "full_description", "level", "schedule", "status", "cover_image_url"] as const;
  for (const field of fields) { const value = text(body?.[field], field === "full_description" ? 4000 : 500); if (value) payload[field] = value; }
  for (const field of ["monthly_price", "capacity", "duration_days", "sessions_per_week"] as const) { if (body?.[field] !== undefined) { const value = amount(body[field], field === "monthly_price"); if (value === null || (field !== "monthly_price" && value < 1)) return Response.json({ error: "قيمة الدورة غير صالحة." }, { status: 400 }); payload[field] = value; } }
  if (body?.coach_id !== undefined) {
    if (!isUuid(body.coach_id)) return Response.json({ error: "معرّف الكابتن غير صالح." }, { status: 400 });
    try {
      const response = await supabaseRest(`staff?select=id&id=eq.${body.coach_id}&employment_status=eq.${encodeURIComponent("نشط")}&limit=1`);
      if (!response.ok) throw new Error();
      if (!(await response.json()).length) return Response.json({ error: "اختر كابتنًا نشطًا." }, { status: 400 });
      payload.coach_id = body.coach_id;
    } catch {
      return Response.json({ error: "تعذر التحقق من الكابتن." }, { status: 503 });
    }
  }
  if (!Object.keys(payload).length) return Response.json({ error: "لا توجد تعديلات للحفظ." }, { status: 400 });
  try { assertWriteAccess(); const result = await supabaseRest(`courses?id=eq.${id}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(payload) }); if (!result.ok) throw new Error(); const [course] = await result.json(); if (!course) return Response.json({ error: "الدورة غير موجودة." }, { status: 404 }); await audit(auth.session?.id, "update_course", "courses", id, payload); return Response.json({ course }); } catch { return Response.json({ error: "تعذر حفظ تعديلات الدورة." }, { status: 503 }); }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, ["admin"]); if (auth.response) return auth.response;
  const { id } = await context.params; if (!isUuid(id)) return Response.json({ error: "معرّف الدورة غير صالح." }, { status: 400 });
  try { assertWriteAccess(); const result = await supabaseRest(`courses?id=eq.${id}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ status: "مؤرشف" }) }); if (!result.ok) throw new Error(); const [course] = await result.json(); if (!course) return Response.json({ error: "الدورة غير موجودة." }, { status: 404 }); await audit(auth.session?.id, "archive_course", "courses", id); return Response.json({ ok: true }); } catch { return Response.json({ error: "تعذر أرشفة الدورة." }, { status: 503 }); }
}
