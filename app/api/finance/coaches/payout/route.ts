import {clubWeek,clubDate,isCalendarDate} from "@/lib/club-date";
import { requireRole } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";
import { isUuid } from "@/lib/api-utils";

export async function POST(request: Request) {
  const auth = await requireRole(request,["admin"]); if (auth.response) return auth.response;
  try {
    assertWriteAccess();
    const body = await request.json() as { weekStart?:string; coachId?: string; amount?: number; sourceAccountId?: string; method?: string; note?: string; idempotencyKey?: string };
    const amount = Number(body.amount);
    if (!isUuid(body.coachId) || !isUuid(body.sourceAccountId) || !Number.isFinite(amount) || amount <= 0 || Number(amount.toFixed(2))!==amount || amount > 999999999999) return Response.json({ error:"تأكد من حساب الصرف والكابتن والمبلغ." },{status:400});
    const week=body.weekStart;
    if(week!==undefined&&(typeof week!=="string"||!isCalendarDate(week)||week>clubDate()||clubWeek(week).start!==week))
      return Response.json({error:"اختر أسبوعاً يبدأ يوم السبت."},{status:400});
    const response = await supabaseRest(week?"rpc/ko_week_payout":"rpc/finance_create_coach_payout", { method:"POST", body:JSON.stringify({ ...(week?{p_start:week}:{}),p_coach_id:body.coachId, p_amount:amount, p_source_account_id:body.sourceAccountId, p_method:body.method || "cash", p_note:body.note || null, p_idempotency_key:body.idempotencyKey || crypto.randomUUID(), p_actor_id:auth.session!.id }) });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      if(result?.message==="Payout key already used for another request") return Response.json({error:"رقم العملية مستخدم لدفعة أخرى."},{status:409});
      if (result?.message === "Cashbox day is closed") return Response.json({error:"الصندوق مقفل أو توجد جلسة سابقة مفتوحة."},{status:409});
      if (["Insufficient unit cash","Payout exceeds the coach payable balance", "Insufficient account balance"].includes(result?.message)) {
        return Response.json({ error: "مستحقات الكابتن أو رصيد الحساب لا يكفيان لهذه الدفعة." }, { status: 409 });
      }
      throw new Error();
    }
    return Response.json({ payoutId:await response.json() },{status:201});
  } catch { return Response.json({ error:"Unable to post the coach payout." },{status:503}); }
}
