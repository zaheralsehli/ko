import { isUuid, text } from "@/lib/api-utils";
import { clubDate, isCalendarDate } from "@/lib/club-date";
import { requireBilling, outsideDepartment } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const auth = await requireBilling(request);
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null);
  const day = text(body?.resumeOn, 10);
  const reason = text(body?.reason, 300);
  if (!isUuid(id) || !isUuid(body?.idempotencyKey) ||
    (body?.action !== "resume" && (body?.action !== "freeze" || !isCalendarDate(day) || day <= clubDate() || !reason))) {
    return Response.json({ error: "حدّد تاريخ عودة بعد اليوم وسبب التجميد." }, { status: 400 });
  }
  try {
    assertWriteAccess();
    const res = await supabaseRest("rpc/ko_freeze", { method:"POST", body:JSON.stringify({
      p_member:id, p_actor:auth.session!.id, p_resume:body.action === "resume" ? null : day,
      p_reason:reason, p_key:body.idempotencyKey
    }) });
    const data = await res.json();
    if (res.ok) return Response.json({ renewalDate:data });
    if (data.message === "Denied") return outsideDepartment();
    return Response.json({ error:"تحقّق من حالة الاشتراك وتاريخ العودة ثم حدّث الصفحة." }, { status:409 });
  } catch {
    return Response.json({ error:"تعذر تعديل التجميد." }, { status:503 });
  }
}
