import { isUuid, text } from "@/lib/api-utils";
import { clubDate, isCalendarDate } from "@/lib/club-date";
import { requireRole } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";

function validPeriod(from: string, to: string) {
  return isCalendarDate(from) && isCalendarDate(to) && from <= to && to <= clubDate();
}

async function read(path: string) {
  const response = await supabaseRest(path);
  if (!response.ok) throw new Error();
  return response.json();
}

export async function GET(request: Request) {
  const auth = await requireRole(request, ["admin", "investor"]);
  if (auth.response) return auth.response;
  const session = auth.session!;
  const admin = session.role === "admin";
  const { searchParams } = new URL(request.url);
  const to = searchParams.get("to") || clubDate();
  const from = searchParams.get("from") || `${to.slice(0, 7)}-01`;
  if (!validPeriod(from, to)) return Response.json({ error: "اختر فترة صالحة." }, { status: 400 });
  try {

    const [partners, preview, investors] = await Promise.all([
      read(`finance_partner_balances?select=id,name,partner_type,profile_id,distribution_due&active=eq.true&order=name.asc`),
      supabaseRest("rpc/finance_partner_distribution_preview", {
        method: "POST", body: JSON.stringify({ p_start: from, p_end: to }),
      }).then(async response => { if (!response.ok) throw new Error(); return response.json(); }),
      admin ? read("profiles?select=id,full_name&active=eq.true&role=eq.investor&order=full_name.asc") : [],
    ]);
    const ids = (partners as Array<{ id: string }>).map(row => row.id).filter(isUuid);
    const ledger = ids.length ? await read(`partner_ledger_entries?select=id,partner_id,voucher_id,entry_type,direction,amount,occurred_at,reason&partner_id=in.(${ids.join(",")})&order=occurred_at.desc,id.asc&limit=100`) : [];
    return Response.json({ partners, preview, investors, ledger, canManage: admin });
  } catch {
    return Response.json({ error: "تعذر تحميل حسابات الشركاء." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const auth = await requireRole(request, ["admin"]);
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null);
  const actor = auth.session!.id;
  try {
    assertWriteAccess();
    if (body?.operation === "linkInvestor") {
      if (!isUuid(body.partnerId) || !isUuid(body.profileId)) return Response.json({ error: "اختر المستثمر وحسابه." }, { status: 400 });
      const profiles = await read(`profiles?select=id&id=eq.${body.profileId}&role=eq.investor&active=eq.true&limit=1`);
      if (!profiles.length) return Response.json({ error: "حساب المستثمر غير مفعّل." }, { status: 400 });
      const response = await supabaseRest(`finance_partners?id=eq.${body.partnerId}&partner_type=eq.investor&active=eq.true`, {
        method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ profile_id: body.profileId }),
      });
      if (!response.ok) throw new Error();
      if (!(await response.json()).length) return Response.json({ error: "حساب الشريك غير متاح." }, { status: 404 });
      return Response.json({ linked: true });
    }

    let rpc: string;
    let fields: object;
    if (body?.operation === "approve") {
      const from = text(body.from, 10);
      const to = text(body.to, 10);
      if (!validPeriod(from, to) || to >= clubDate()) return Response.json({ error: "اختر فترة انتهت قبل اليوم." }, { status: 400 });
      rpc = "finance_approve_partner_period";
      fields = { p_from: from, p_to: to, p_actor: actor };
    } else if (body?.operation === "payout" || body?.operation==="advance") {
      const amount = Number(body.amount);
      const key = text(body.idempotencyKey, 100);
      if (!isUuid(body.partnerId) || !isUuid(body.accountId) || !Number.isFinite(amount) || amount <= 0
        || amount > 999999999999 || Number(amount.toFixed(2)) !== amount || !key) {
        return Response.json({ error: "اختر الشريك وحساب الصرف والمبلغ." }, { status: 400 });
      }
      rpc = body.operation==="advance"?"ko_partner_advance":"finance_pay_partner_distribution";
      fields = { p_partner: body.partnerId, p_account: body.accountId, p_amount: amount, p_key: key, p_actor: actor };
    } else {
      return Response.json({ error: "العملية غير صالحة." }, { status: 400 });
    }
    const response = await supabaseRest(`rpc/${rpc}`, { method: "POST", body: JSON.stringify(fields) });
    const result = await response.json();
    if (response.ok) return Response.json({ result });
    if (result.message === "Month closed") return Response.json({error:"الشهر المالي مقفل. راجع الإدارة لإعادة فتحه قبل التعديل."},{status:409});
    const messages: Record<string, string> = {
      "Period overlaps an approved distribution": "الفترة تتداخل مع توزيع معتمد.",
      "Partner shares change inside the period": "النسب تغيّرت ضمن الفترة. قسّمها حسب تاريخ سريان النسبة.",
      "Active partner shares must total 100 percent": "إجمالي نسب الشركاء الفعالة يجب أن يكون 100٪.",
      "No profit is available to distribute": "لا يوجد ربح قابل للتوزيع لهذه الفترة.",
      "Payout exceeds partner balance": "المبلغ أكبر من مستحقات الشريك.",
      "Insufficient unit cash": "استلم النقد في صندوق الإدارة أولاً.",
      "Insufficient account balance": "رصيد حساب الصرف لا يكفي.",
      "Payout key already used for another request": "استُخدم الطلب لعملية صرف مختلفة.",
      "Partner is unavailable": "حساب الشريك غير متاح.",
      "Account is unavailable": "حساب الصرف غير متاح.",
      "Cashbox day is closed": "الصندوق مقفل لليوم.",
    };
    if (Object.hasOwn(messages, result.message)) return Response.json({ error: messages[result.message] }, { status: 409 });
    throw new Error();
  } catch {
    return Response.json({ error: "تعذر تسجيل عملية الشركاء." }, { status: 503 });
  }
}
