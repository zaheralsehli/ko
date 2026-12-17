import { requireRole } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";
import { clubDate, isCalendarDate } from "@/lib/club-date";
import { text } from "@/lib/api-utils";

function validMonth(value:unknown):value is string {
  return typeof value==="string" && value>="2000-01" && value<=clubDate().slice(0,7) && isCalendarDate(value+"-01");
}
const fail=()=>Response.json({error:"تعذّر الوصول إلى سجل الإقفال."},{status:503});

export async function GET(request:Request) {
  const auth=await requireRole(request,["admin","investor"]);
  if(auth.response) return auth.response;
  const month=new URL(request.url).searchParams.get("month");
  if(!validMonth(month)) return Response.json({error:"شهر غير صالح."},{status:400});
  try {
    const response=await supabaseRest(`ko_month_events?select=id,closed,reason,recorded_at,profiles(full_name),snapshot&period=eq.${month}-01&order=id.desc&limit=10`,{cache:"no-store"});
    if(!response.ok) return fail();
    const rows=await response.json();
    return Response.json({
      canManage:auth.session!.role==="admin", complete:month<clubDate().slice(0,7),
      history:rows.map((event:{id:number;closed:boolean;reason:string;recorded_at:string;profiles:{full_name:string}|null;snapshot:{net:number}})=>({
        id:event.id,closed:event.closed,reason:event.reason,at:event.recorded_at,
        actor:event.profiles?.full_name,net:event.snapshot.net
      }))
    },{headers:{"Cache-Control":"no-store"}});
  } catch {return fail();}
}

const messages:Record<string,string>={
  "Month changed":"حالة الشهر تغيّرت. حدّث الصفحة ثم حاول مجدداً.",
  "Cash pending":"راجع يوميات الشهر. أكمل العدّ والإقفال والتسليم وعالج أي فرق بالصندوق.",
  "Approval pending":"يوجد سند مسوّدة أو بانتظار الاعتماد ضمن الشهر.",
  "Reason required":"اكتب سبب إعادة الفتح.",
  "Incomplete month":"يمكن إقفال شهر منتهٍ فقط.",
};
export async function POST(request:Request) {
  const auth=await requireRole(request,["admin"]);
  if(auth.response) return auth.response;
  const body=await request.json().catch(()=>null);
  const reason=text(body?.reason,500);
  if(!validMonth(body?.month) || body.month>=clubDate().slice(0,7) || !Number.isSafeInteger(body.version)
     || body.version<0 || typeof body.closed!=="boolean" || (!body.closed && !reason)) {
    return Response.json({error:"اختر شهراً منتهياً وأدخل سبب إعادة الفتح عند الحاجة."},{status:400});
  }
  try {
    assertWriteAccess();
    const response=await supabaseRest("rpc/ko_month_change",{method:"POST",body:JSON.stringify({
      p_period:body.month+"-01",p_closed:body.closed,p_reason:reason,p_actor:auth.session!.id,p_version:body.version
    })});
    const result=await response.json();
    if(response.ok) return Response.json({id:result});
    if(result.message==="Denied") return Response.json({error:"للمدير فقط."},{status:403});
    const message=result.code==="55P03"?"توجد عملية مالية جارية. حاول بعد انتهائها.":messages[result.message];
    return message?Response.json({error:message},{status:409}):fail();
  } catch {return fail();}
}
