import { isUuid, text } from "@/lib/api-utils";
import { clubDate, isCalendarDate } from "@/lib/club-date";
import { requireBilling, checkBillingTarget } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params; if (!isUuid(id)) return Response.json({ error: "معرّف المتدرب غير صالح." }, { status: 400 });
  const auth = await requireBilling(request); if (auth.response) return auth.response;
  const body = await request.json().catch(() => null) as Record<string,unknown> | null; const courseId = text(body?.courseId, 50); const endDate = text(body?.endDate, 20); const value = Number(body?.amount); const paid = body?.paid !== false; const method = text(body?.method,50) || "نقدي"; const rawKey = text(body?.idempotencyKey,100) || crypto.randomUUID();
  const key = auth.session!.supervisor && rawKey ? auth.session!.id + ":" + rawKey : rawKey;
  if (!isUuid(courseId) || (auth.session!.supervisor && !["نقدي","تحويل بنكي","محفظة إلكترونية"].includes(method)) || !isCalendarDate(endDate) || endDate < clubDate() || !Number.isFinite(value) || value <= 0
    || value > 999999999999 || Number(value.toFixed(2)) !== value) return Response.json({ error: "اختر دورة ومبلغًا موجبًا وتاريخ انتهاء صالحًا." }, { status: 400 });
  try {
    const denied = await checkBillingTarget(auth.session!, id, "courses", courseId);
    if (denied) return denied;
    assertWriteAccess();
    const response = await supabaseRest("rpc/renew_membership", { method: "POST", body: JSON.stringify({ p_member_id: id, p_course_id: courseId, p_end_date: endDate, p_amount: value, p_paid: paid, p_method: method, p_idempotency_key: key }) });
    if (!response.ok) {
      const error = await response.json().catch(() => null) as { message?: string } | null;
      if (error?.message === "Cashbox day is closed") return Response.json({error:"الصندوق مقفل أو توجد جلسة سابقة مفتوحة."},{status:409});
      if (error?.message?.startsWith("Renewal key")) return Response.json({ error: "استُخدم الطلب لعملية تجديد مختلفة." }, { status: 409 });
      if (error?.message === "Course must be active" || error?.message === "Invalid renewal values") {
        return Response.json({ error: "الدورة غير نشطة أو بيانات الاشتراك غير صالحة." }, { status: 400 });
      }
      throw new Error();
    }
    return Response.json({ renewal: await response.json() }, { status: 201 });
  } catch { return Response.json({ error: "تعذر إتمام التجديد. لم يتم تسجيل عملية جزئية." }, { status: 503 }); }
}
