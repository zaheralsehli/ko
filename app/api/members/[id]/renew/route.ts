import { isUuid, text } from "@/lib/api-utils";
import { isCalendarDate } from "@/lib/club-date";
import { requireBilling, checkBillingTarget } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params; if (!isUuid(id)) return Response.json({ error: "معرّف المتدرب غير صالح." }, { status: 400 });
  const auth = await requireBilling(request); if (auth.response) return auth.response;
  const body = await request.json().catch(() => null) as Record<string,unknown> | null; const courseId = text(body?.courseId, 50); const startDate=text(body?.startDate,20); const endDate = text(body?.endDate, 20); const value = Number(body?.amount); const paid = body?.paid !== false; const method = text(body?.method,50) || "نقدي"; const rawKey = text(body?.idempotencyKey,100) || crypto.randomUUID();
  const previous=body?.previouslyPaid===true;
  if((body?.previouslyPaid!==undefined&&typeof body.previouslyPaid!=="boolean")||(previous&&paid))
    return Response.json({error:"اختر حالة دفع واحدة فقط."},{status:400});
  const discount = Number(body?.discount ?? 0);
  const percent = body?.percent == null ? null : Number(body.percent);
  if (percent !== null && (!Number.isFinite(percent) || percent<0 || percent>100 || Number(percent.toFixed(2))!==percent))
    return Response.json({error:"نسبة الخصم من صفر حتى ١٠٠."},{status:400});
  const months = Number(body?.months ?? 0);
  const reason = text(body?.discountReason, 300);
  if (![0,1,2,3,6,12].includes(months) || !Number.isFinite(discount) || discount < 0 ||
      Number(discount.toFixed(2)) !== discount || discount > value || (discount > 0 && !reason)) {
    return Response.json({error:"أدخل خصماً لا يتجاوز المبلغ مع سبب الخصم."},{status:400});
  }
  const key = auth.session!.supervisor && rawKey ? auth.session!.id + ":" + rawKey : rawKey;
  if (!isUuid(courseId) || (auth.session!.supervisor && !["نقدي","تحويل بنكي","محفظة إلكترونية"].includes(method)) || !isCalendarDate(endDate) || !isCalendarDate(startDate) || endDate <= startDate || !Number.isFinite(value) || value <= 0
    || value > 999999999999 || Number(value.toFixed(2)) !== value) return Response.json({ error: "اختر دورة ومبلغًا موجبًا وتاريخ انتهاء صالحًا." }, { status: 400 });
  try {
    const denied = await checkBillingTarget(auth.session!, id, "courses", courseId);
    if (denied) return denied;
    assertWriteAccess();
    const response = await supabaseRest("rpc/ko_renew_settlement", { method: "POST", body: JSON.stringify({ p_member_id: id, p_course_id: courseId, p_start:startDate,p_confirm:body?.confirmPending===true,p_end_date: endDate, p_amount: value, p_previous:previous,p_paid: paid, p_method: method, p_idempotency_key: key, p_discount: discount, p_reason: reason, p_actor: auth.session!.id, p_months: months, p_percent:percent, p_remember:body?.remember===true }) });
    if (!response.ok) {
      const error = await response.json().catch(() => null) as { message?: string } | null;
      if(error?.message==="Pending bills")return Response.json({pending:true,error:"توجد فاتورة معلقة. راجع المدفوعات."},{status:409});
      if(error?.message==="Overlap")return Response.json({error:"المدة تتداخل مع اشتراك آخر. عدّل تواريخه أو ألغِ الفاتورة الخاطئة غير المسددة من المدفوعات."},{status:409});
      if(error?.message==="Archived")return Response.json({error:"الملف مؤرشف."},{status:409});
      if (error?.message === "Coach changed") return Response.json({error:"تغيّر الكابتن. حدّث الملف واختر دورة الكابتن الحالي."},{status:409});
      if (error?.message === "Denied") return Response.json({error:"تأكد من اختيار دورة الكابتن المسؤول."},{status:403});
      if (error?.message === "Discount reason required" || error?.message === "Invalid discount") return Response.json({error:"تحقق من الخصم واذكر سبب تخفيض السعر."},{status:400});
      if (error?.message === "Membership frozen") return Response.json({error:"الاشتراك مجمّد."},{status:409});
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
