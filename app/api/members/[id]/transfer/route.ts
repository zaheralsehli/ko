import { isUuid,text } from "@/lib/api-utils";
import { canSeeStaff,requireBilling,outsideDepartment,staffFilter } from "@/lib/request-auth";
import { assertWriteAccess,supabaseRest } from "@/lib/supabase-rest";

type Context={params:Promise<{id:string}>};
async function rows<T>(path:string):Promise<T[]> {
  const r=await supabaseRest(path,{cache:"no-store"});
  if(!r.ok) throw new Error("Transfer data unavailable");
  return r.json();
}

export async function GET(request:Request,context:Context){
  const auth=await requireBilling(request);
  if(auth.response)return auth.response;
  const session=auth.session!;
  const {id}=await context.params;
  if(!isUuid(id))return outsideDepartment();
  try{
    const [member]=await rows<{assigned_coach_id:string;staff:{department:string}}>(
      `members?archived_at=is.null&select=assigned_coach_id,staff!members_assigned_coach_id_fkey(department)&id=eq.${id}${staffFilter(session,"assigned_coach_id")}`);
    const unit=member?.staff?.department;
    if(!unit || !["men","women"].includes(unit))return outsideDepartment();
    const [coaches,history]=await Promise.all([
      rows<{id:string;full_name:string}>(`staff?select=id,full_name&department=eq.${unit}&supervises=eq.false&employment_status=eq.${encodeURIComponent("نشط")}&id=neq.${member.assigned_coach_id}${staffFilter(session,"id")}&order=full_name.asc`),
      rows(`ko_coach_transfers?select=id,from_name,to_name,course_name,reason,transferred_at&member_id=eq.${id}&order=transferred_at.desc&limit=20`)
    ]);
    const courses=coaches.length ? await rows<{id:string;coach_id:string;name:string;schedule:string;monthly_price:number}>(
      `courses?select=id,coach_id,name,schedule,monthly_price&status=eq.${encodeURIComponent("نشط")}&coach_id=in.(${coaches.map(c=>c.id).join(",")})&order=name.asc`) : [];
    return Response.json({coaches:coaches.filter(c=>courses.some(x=>x.coach_id===c.id)),courses,history},{headers:{"Cache-Control":"no-store"}});
  }catch{return Response.json({error:"تعذّر تحميل خيارات النقل."},{status:503});}
}

export async function POST(request:Request,context:Context){
  const auth=await requireBilling(request);
  if(auth.response)return auth.response;
  const {id}=await context.params;
  const body=await request.json().catch(()=>null);
  const reason=text(body?.reason,300);
  if(![id,body?.from,body?.to,body?.course,body?.idempotencyKey].every(isUuid) || !reason || body.from===body.to)
    return Response.json({error:"اختر كابتناً مختلفاً ودورة واكتب سبب النقل."},{status:400});
  if(!canSeeStaff(auth.session!,body.from)||!canSeeStaff(auth.session!,body.to))return outsideDepartment();
  try{
    assertWriteAccess();
    const r=await supabaseRest("rpc/ko_transfer_coach",{method:"POST",body:JSON.stringify({
      p_member:id,p_from:body.from,p_to:body.to,p_course:body.course,p_actor:auth.session!.id,p_reason:reason,p_key:body.idempotencyKey
    })});
    const result=await r.json();
    if(r.ok)return Response.json({id:result});
    if(result.message==="Denied")return outsideDepartment();
    const errors:Record<string,string>={Full:"الدورة مكتملة العدد.",Frozen:"استأنف الاشتراك قبل النقل.",
      "Conflicting courses":"يوجد اشتراك سارٍ مع كابتن آخر. راجع الاشتراكات أولاً."};
    return Response.json({error:errors[result.message]||"تغيّرت بيانات المتدرب أو الدورة. حدّث الملف قبل إعادة المحاولة."},{status:409});
  }catch{return Response.json({error:"تعذّر تأكيد النقل. حدّث الملف للتحقق."},{status:503});}
}
