import { getSessionProfile, outsideDepartment } from "@/lib/request-auth";
import { supabaseRest, assertWriteAccess } from "@/lib/supabase-rest";
import { isCalendarDate } from "@/lib/club-date";

const uuid = (v:unknown) => typeof v==="string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
async function notices(request:Request) {
  const user=await getSessionProfile(request);
  const write=request.method==="POST";
  if(!user || user.role==="investor" || (write && (user.role==="customer" || request.headers.get("content-type")!=="application/json"))) return outsideDepartment();
  const body=write?await request.json().catch(()=>null):{op:"list"};
  if(write && (!uuid(body?.target) || !["publish","withdraw"].includes(body.op) ||
    (body.op==="publish" && (typeof body.day!=="string" || !isCalendarDate(body.day) || (body.slot!==null && !uuid(body.slot)))))) {
    return Response.json({error:"راجعي اختيار الحصة والتاريخ."},{status:400});
  }
  try {
    assertWriteAccess();
    const result=await supabaseRest("rpc/ko_breaks",{method:"POST",cache:"no-store",
      body:JSON.stringify({p_actor:user.id,op:body.op,target:body.target??null,slot:body.slot??null,on_day:body.day??null})});
    const data=await result.json();
    if(result.ok) return Response.json(data,{headers:{"Cache-Control":"private, no-store"}});
    if(data.message==="Already posted") return Response.json({error:"يوجد تعطيل متداخل. راجع التنبيهات المنشورة أولاً."},{status:409});
    if(data.message==="Invalid break") return Response.json({error:"تأكد من صلاحيتك والموعد المحدد."},{status:400});
  } catch {}
  return Response.json({error:"تعذّر تحديث تنبيهات الحصص."},{status:503});
}
export {notices as GET,notices as POST};
