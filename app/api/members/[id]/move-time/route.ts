import { isUuid,text } from "@/lib/api-utils";
import { requireBilling,checkBillingTarget,outsideDepartment } from "@/lib/request-auth";
import { assertWriteAccess,supabaseRest } from "@/lib/supabase-rest";

export async function POST(request:Request, context:{params:Promise<{id:string}>}) {
 const auth=await requireBilling(request);
 if(auth.response)return auth.response;
 const {id}=await context.params;
 const b=await request.json().catch(()=>null);
 const [sub,old,next]=[b?.subscriptionId,b?.oldCourse,b?.courseId].map(v=>text(v,50));
 if(![id,sub,old,next].every(v=>isUuid(v))||old===next)return Response.json({error:"اختر موعداً مختلفاً."},{status:400});
 try{
   const denied=await checkBillingTarget(auth.session!,id,"courses",next);
   if(denied)return denied;
   assertWriteAccess();
   const r=await supabaseRest("rpc/ko_move_time",{method:"POST",body:JSON.stringify({p_actor:auth.session!.id,p_member:id,p_sub:sub,p_old:old,p_new:next})});
   const data=await r.json();
   if(r.ok)return Response.json({subscriptionId:data});
   if(data.message==="Denied")return outsideDepartment();
   return Response.json({error:data.message==="Full"?"الموعد مكتمل.":data.message==="Duplicate"?"المتدرب مسجل بهذا الموعد.":"تغيّر الاشتراك أو انتهى. حدّث الصفحة."},{status:409});
 }catch{return Response.json({error:"تعذر تغيير الموعد."},{status:503});}
}
