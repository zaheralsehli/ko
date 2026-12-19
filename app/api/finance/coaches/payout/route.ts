import {clubWeek,clubDate,isCalendarDate} from "@/lib/club-date";
import { requireBilling,canSeeStaff,outsideDepartment } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";
import { isUuid } from "@/lib/api-utils";

export async function GET(request:Request){
  const auth=await requireBilling(request);
  if(auth.response)return auth.response;
  if(!auth.session.supervisor)return outsideDepartment();
  try{
    const response=await supabaseRest("rpc/ko_section_coaches",{method:"POST",body:JSON.stringify({p_actor:auth.session.id})});
    if(!response.ok)throw new Error();
    return Response.json({coaches:await response.json()},{headers:{"Cache-Control":"private, no-store"}});
  }catch{return Response.json({error:"تعذّر تحميل كباتن القسم."},{status:503});}
}

export async function POST(request: Request) {
  const auth = await requireBilling(request); if (auth.response) return auth.response;
  try {
    assertWriteAccess();
    const body = await request.json() as { kind?:string; weekStart?:string; coachId?: string; amount?: number; sourceAccountId?: string; method?: string; note?: string; idempotencyKey?: string };
    const amount = Number(body.amount);
    if (!isUuid(body.coachId) || !isUuid(body.sourceAccountId) || !Number.isFinite(amount) || amount <= 0 || Number(amount.toFixed(2))!==amount || amount > 999999999999) return Response.json({ error:"تأكد من حساب الصرف والكابتن والمبلغ." },{status:400});
    const week=body.weekStart;
    if(week!==undefined&&(typeof week!=="string"||!isCalendarDate(week)||week>clubDate()||clubWeek(week).start!==week))
      return Response.json({error:"اختر أسبوعاً يبدأ يوم السبت."},{status:400});
    const session=auth.session;
    if(session.supervisor&&(!canSeeStaff(session,body.coachId)||body.coachId===session.staffId||
      body.method!=="نقدي"||!isUuid(body.idempotencyKey)||!["commission","share","advance"].includes(body.kind??"commission")))return outsideDepartment();
    if(!session.supervisor&&body.kind&&body.kind!=="commission")return outsideDepartment();
    const response = session.supervisor?await supabaseRest("rpc/ko_section_payout",{method:"POST",body:JSON.stringify({
      p_actor:session.id,p_coach:body.coachId,p_account:body.sourceAccountId,p_amount:amount,
      p_kind:body.kind??"commission",p_week:week??null,p_note:typeof body.note==="string"?body.note.trim().slice(0,500)||null:null,p_key:body.idempotencyKey
    })}):await supabaseRest(week?"rpc/ko_week_payout":"rpc/finance_create_coach_payout", { method:"POST", body:JSON.stringify({ ...(week?{p_start:week}:{}),p_coach_id:body.coachId, p_amount:amount, p_source_account_id:body.sourceAccountId, p_method:body.method || "cash", p_note:body.note || null, p_idempotency_key:body.idempotencyKey || crypto.randomUUID(), p_actor_id:auth.session!.id }) });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      if(["Denied","Department mismatch"].includes(result?.message))return outsideDepartment();
      if(result?.message==="Invalid payout")return Response.json({error:"اختر نوع الصرف المناسب للكابتن."},{status:400});
      if(result?.message==="Month closed")return Response.json({error:"الشهر المالي مقفل."},{status:409});
      if(result?.message==="Payout key already used for another request") return Response.json({error:"رقم العملية مستخدم لدفعة أخرى."},{status:409});
      if (result?.message === "Cashbox day is closed") return Response.json({error:"الصندوق مقفل أو توجد جلسة سابقة مفتوحة."},{status:409});
      if (["Insufficient unit cash","Payout exceeds the coach payable balance", "Insufficient account balance"].includes(result?.message)) {
        return Response.json({ error: "مستحقات الكابتن أو رصيد الحساب لا يكفيان لهذه الدفعة." }, { status: 409 });
      }
      throw new Error();
    }
    return Response.json({ payoutId:await response.json() },{status:201});
  } catch { return Response.json({ error:"تعذّر تسجيل الدفعة. راجع السندات قبل إعادة المحاولة." },{status:503}); }
}
