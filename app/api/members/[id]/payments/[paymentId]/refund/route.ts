import { isUuid, text } from "@/lib/api-utils";
import { requireBilling, checkBillingTarget } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";

export async function POST(request: Request, { params }: { params: Promise<{ id: string; paymentId: string }> }) {
  const auth = await requireBilling(request);
  if (auth.response) return auth.response;
  const { id, paymentId } = await params;
  const body = await request.json().catch(() => null);
  const amount = Number(body?.amount);
  const reason = text(body?.reason, 500);
  const rawKey = text(body?.idempotencyKey, 100);
  const key = auth.session!.supervisor && rawKey ? auth.session!.id + ":" + rawKey : rawKey;
  if (!isUuid(id) || !isUuid(paymentId) || !Number.isFinite(amount) || Number(amount.toFixed(2)) !== amount || amount <= 0 || amount > 999999999999 || !reason || !key) {
    return Response.json({ error: "أدخل مبلغ الاسترداد وسببه." }, { status: 400 });
  }
  try {
    const denied = await checkBillingTarget(auth.session!, id, "payments", paymentId);
    if (denied) return denied;
    assertWriteAccess();
    const response = await supabaseRest("rpc/finance_refund_payment", {
      method: "POST", body: JSON.stringify({ p_payment_id: paymentId, p_member_id: id, p_amount: amount, p_reason: reason, p_key: key, p_actor: auth.session!.id }),
    });
    const result = await response.json();
    if (response.ok) return Response.json({ voucher: result }, { status: 201 });
    if (result.message === "Month closed") return Response.json({error:"الشهر المالي مقفل. راجع الإدارة لإعادة فتحه قبل التعديل."},{status:409});
    if (result.message === "Payment not found") return Response.json({ error: "الدفعة غير موجودة." }, { status: 404 });
    const conflicts: Record<string, string> = {
      "Refund exceeds the payment": "المبلغ يتجاوز المتاح للاسترداد.",
      "Insufficient account balance": "رصيد حساب القبض لا يكفي للاسترداد.",
      "Original receipt is unavailable": "السند الأصلي غير متاح. راجع ربط الدفعة القديمة قبل الاسترداد.",
      "Cashbox day is closed": "الصندوق مقفل لليوم.",
      "Refund key already used for another request": "استُخدم الطلب لعملية استرداد مختلفة.",
    };
    if (Object.hasOwn(conflicts, result.message)) return Response.json({ error: conflicts[result.message] }, { status: 409 });
    throw new Error();
  } catch {
    return Response.json({ error: "تعذر تسجيل الاسترداد." }, { status: 503 });
  }
}
