import { isUuid, text } from "@/lib/api-utils";
import { requireBilling, checkBillingTarget } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";

export async function POST(request: Request, { params }: { params: Promise<{ id: string; invoiceId: string }> }) {
  const auth = await requireBilling(request);
  if (auth.response) return auth.response;
  const { id, invoiceId } = await params;
  const body = await request.json().catch(() => null);
  const convert = body?.action === "collect_previous";
  if (convert && body.confirmed !== true) return Response.json({error:"أكّد أن المبلغ لم يُحتسب من قبل."},{status:400});
  const amount = Number(body?.amount);
  const method = text(body?.method, 50);
  const rawKey = text(body?.idempotencyKey, 100);
  const key = auth.session!.supervisor && rawKey ? auth.session!.id + ":" + rawKey : rawKey;
  if (!isUuid(id) || !isUuid(invoiceId) || !Number.isFinite(amount) || Number(amount.toFixed(2)) !== amount || amount <= 0 || amount > 999999999999
    || !["نقدي", "تحويل بنكي", "محفظة إلكترونية"].includes(method) || !key) {
    return Response.json({ error: "بيانات الدفعة غير صالحة." }, { status: 400 });
  }
  try {
    const denied = await checkBillingTarget(auth.session!, id, "invoices", invoiceId);
    if (denied) return denied;
    assertWriteAccess();
    const response = await supabaseRest(convert ? "rpc/ko_collect_previous" : "rpc/finance_record_invoice_payment", {
      method: "POST",
      body: JSON.stringify({ p_invoice_id: invoiceId, p_member_id: id, p_amount: amount, p_method: method, p_key: convert ? undefined : key, p_actor: auth.session!.id }),
    });
    const result = await response.json();
    if (response.ok) return Response.json({ payment: result }, { status: 201 });
    if (result.message === "Denied") return Response.json({error:"لا تملك صلاحية القبض لهذه الفاتورة."},{status:403});
    if (result.message === "Month closed") return Response.json({error:"الفترة المالية مقفلة. راجع الإدارة."},{status:409});
    if (result.message === "Existing receipt" || result.message === "Invalid conversion")
      return Response.json({error:"يوجد قبض سابق أو تغيّرت الفاتورة. حدّث الصفحة وراجع سجل الدفعات."},{status:409});
    if (result.message === "Cashbox day is closed") return Response.json({error:"الصندوق مقفل أو توجد جلسة سابقة مفتوحة."},{status:409});
      if (result.message === "Invoice not found") return Response.json({ error: "الفاتورة غير موجودة." }, { status: 404 });
    if (["Invoice is not open", "Payment exceeds invoice balance", "Payment key already used for another request"].includes(result.message)) {
      return Response.json({ error: "الفاتورة مغلقة أو مبلغ الدفعة يتجاوز الرصيد المتبقي أو يتعارض مع طلب سابق." }, { status: 409 });
    }
    throw new Error();
  } catch {
    return Response.json({ error: "تعذر تسجيل الدفعة. أعد المحاولة." }, { status: 503 });
  }
}
