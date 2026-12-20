import {requireBilling,outsideDepartment} from "@/lib/request-auth";
import {assertWriteAccess,supabaseRest} from "@/lib/supabase-rest";
import {isUuid} from "@/lib/api-utils";
import {isCalendarDate} from "@/lib/club-date";

async function handle(request:Request,write:boolean){
  const auth=await requireBilling(request);
  if(auth.response)return auth.response;
  if(!auth.session.supervisor)return outsideDepartment();
  const args:Record<string,unknown>={p_actor:auth.session.id};
  try{
    if(write){
      assertWriteAccess();
      const b=await request.json().catch(()=>null);
      const salary=b?.kind==="salary";
      if(!b||(!salary&&b.kind!=="investor")||!isUuid(b.key)||!Number.isFinite(b.amount)||b.amount<=0||
        b.amount>999999999999||Number(b.amount.toFixed(2))!==b.amount||b.employee||b.account||
        (salary?(!isCalendarDate(b.month)||!b.month.endsWith("-01")||b.investor):(!isUuid(b.investor)||b.month)))
        return Response.json({error:"راجع المبلغ ونوع الصرف."},{status:400});
      Object.assign(args,{p_key:b.key,p_month:salary?b.month:null,p_investor:salary?null:b.investor,p_amount:b.amount});
    }
    const r=await supabaseRest("rpc/"+(write?"ko_section_payment":"ko_self_service"),{method:"POST",body:JSON.stringify(args)});
    const data=await r.json();
    if(r.ok)return Response.json(data,{headers:{"Cache-Control":"no-store"}});
    if(data.message==="Denied")return outsideDepartment();
    const messages:Record<string,string>={
      "Exceeds salary":"المبلغ أكبر من متبقي راتب الشهر.",
      "Payout exceeds partner balance":"المبلغ يتجاوز حصة المستثمر المعتمدة.",
      "Cashbox day is closed":"الصندوق مقفل اليوم أو توجد جلسة سابقة مفتوحة.",
      "Month closed":"الشهر المالي مقفل.",
      "Conflict":"أعد تحميل الرصيد قبل المتابعة."
    };
    return Response.json({error:messages[data.message]||(/Insufficient/.test(data.message)?"رصيد صندوق القسم غير كافٍ.":"تعذّر تنفيذ العملية. راجع السندات.")},{status:409});
  }catch{return Response.json({error:"تعذّر الاتصال. راجع السندات قبل المحاولة."},{status:503});}
}
export const GET=(req:Request)=>handle(req,false);
export const POST=(req:Request)=>handle(req,true);
