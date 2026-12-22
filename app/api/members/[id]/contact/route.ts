import { phoneDigits } from "@/lib/club-whatsapp.mjs";
import {requireBilling,outsideDepartment} from "@/lib/request-auth";
import {assertWriteAccess,supabaseRest} from "@/lib/supabase-rest";
import {isUuid} from "@/lib/api-utils";
import {clubDate,isCalendarDate} from "@/lib/club-date";

function number(value:string){
  return phoneDigits(value).replace(/[ ()-]/g,"");
}
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){
  const auth=await requireBilling(request);
  if(auth.response)return auth.response;
  const {id}=await params;
  const body=await request.json().catch(()=>null);
  if(!isUuid(id)||!body?.old||!isCalendarDate(body.join_date)||body.join_date>clubDate()||
    ![body.phone,body.whatsapp,body.goals].every(v=>typeof v==="string")||body.goals.length>500)
    return Response.json({error:"تحقق من البيانات وتاريخ الانضمام."},{status:400});
  const phone=number(body.phone), whatsapp=number(body.whatsapp)||phone;
  if([phone,whatsapp].some(n=>n&&!/^\+?[0-9]{7,15}$/.test(n)))
    return Response.json({error:"أدخل رقماً صحيحاً للجوال والواتساب أو اترك الحقل فارغاً."},{status:400});
  try{
    assertWriteAccess();
    const response=await supabaseRest("rpc/ko_edit_member",{method:"POST",body:JSON.stringify({
      p_actor:auth.session.id,p_member:id,p_old:body.old,p_phone:phone||null,p_whatsapp:whatsapp||null,
      p_goals:body.goals.trim()||null,p_join:body.join_date
    })});
    if(response.ok)return Response.json({saved:true});
    const result=await response.json();
    if(result.message==="Denied")return outsideDepartment();
    return Response.json({error:result.message==="Stale"?"تغيّرت البيانات. حدّث الصفحة قبل الحفظ.":"تعذّر تحديث الملف. راجع البيانات."},{status:409});
  }catch{return Response.json({error:"تعذّر الاتصال."},{status:503});}
}
