import { getSessionProfile, outsideDepartment } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";
import { clubDate, clubWeek, isCalendarDate } from "@/lib/club-date";

async function report(request:Request, settle:boolean) {
  const user=await getSessionProfile(request);
  if (!user || (user.role!=="admin" && (settle || !(user.role==="investor" || (user.supervisor && user.department==="men"))))) return outsideDepartment();
  const q=new URL(request.url).searchParams;
  const start=q.get("start")||"";
  const month=q.get("mode")==="month";
  if(!isCalendarDate(start)||start<"2000-01-01"||start>clubDate()||(month?!start.endsWith("-01"):clubWeek(start).start!==start)
    ||(settle && (!month||start.slice(0,7)>=clubDate().slice(0,7)||request.headers.get("content-type")!=="application/json"||
      (await request.json().catch(()=>null))?.confirm!==start)))
    return Response.json({error:"اختر فترة صحيحة."},{status:400});
  try {
    assertWriteAccess();
    const r=await supabaseRest(settle?"rpc/ko_settle_month":"rpc/ko_thursday",{
      method:"POST",cache:"no-store",body:JSON.stringify({p_actor:user.id,p_start:start,...(settle?{}:{p_month:month})})
    });
    const data=await r.json();
    if(r.ok) return Response.json(settle?{ok:true}:data,{headers:{"Cache-Control":"private, no-store"}});
    if(data.message==="Denied")return outsideDepartment();
    const errors:Record<string,string>={
      "Close first":"أقفل الشهر أولاً بعد مراجعة الصناديق.",
      "Period overlaps an approved distribution":"يوجد توزيع معتمد يتداخل مع الشهر. راجع حسابات الشركاء.",
      "Review required":"تغيّر الحساب منذ الإقفال. راجع الإدارة.",
      "Partner shares change inside the period":"تغيّرت النسب خلال الشهر. راجع فترات التوزيع.",
      "Active partner shares must total 100 percent":"تحقق من نسب الشركاء."
    };
    if(Object.hasOwn(errors,data.message))return Response.json({error:errors[data.message]},{status:409});
    throw new Error();
  } catch {return Response.json({error:"تعذّر تحميل الجرد أو تنفيذ التسوية. حدّث الصفحة وراجع السجل."},{status:503});}
}
export const GET=(request:Request)=>report(request,false);
export const POST=(request:Request)=>report(request,true);
