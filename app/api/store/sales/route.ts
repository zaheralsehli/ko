import { isUuid, text } from "@/lib/api-utils";
import { requireRole } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";

export async function POST(request: Request) {
  const auth = await requireRole(request, ["admin"]);
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null);
  const productId = text(body?.productId, 40);
  const quantity = Number(body?.quantity);
  const method = text(body?.method, 50);
  const key = text(body?.idempotencyKey, 100);
  if (!isUuid(productId) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000
    || !["نقدي", "تحويل بنكي", "محفظة إلكترونية"].includes(method) || !key) {
    return Response.json({ error: "اختر منتجًا وكمية وطريقة دفع صالحة." }, { status: 400 });
  }
  try {
    assertWriteAccess();
    const response = await supabaseRest("rpc/create_sale", {
      method: "POST", body: JSON.stringify({
        p_customer_id: null, p_items: [{ product_id: productId, quantity }],
        p_payment_method: method, p_idempotency_key: `store-sale:${key}`,
      }),
    });
    const result = await response.json();
    if (!response.ok) {
      if (result.message?.startsWith("Insufficient stock") || result.message === "Product is not available") {
        return Response.json({ error: "المنتج غير متاح بالكمية المطلوبة." }, { status: 409 });
      }
      throw new Error();
    }
    const voucherResponse = await supabaseRest(`financial_vouchers?select=id,voucher_number&sale_id=eq.${result}&limit=1`);
    const [voucher] = voucherResponse.ok ? await voucherResponse.json() : [];
    return Response.json({ saleId: result, voucher }, { status: 201 });
  } catch {
    return Response.json({ error: "تعذر تسجيل البيع. أعد المحاولة بنفس البيانات." }, { status: 503 });
  }
}
