import {isUuid,text} from "@/lib/api-utils";
import {isCalendarDate} from "@/lib/club-date";
import {requireBilling,outsideDepartment} from "@/lib/request-auth";
import {assertWriteAccess,supabaseRest} from "@/lib/supabase-rest";

export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){
  const auth=await requireBilling(request);
  if(auth.response)return auth.response;
  const {id}=await params;
  const body=await request.json().catch(()=>null);
  const action=body?.action;
  if(action==="delete" && auth.session!.role!=="admin")return outsideDepartment();
  const reason=text(body?.reason,300);
  if(!isUuid(id)||!reason||!["restore","archive","delete","void","dates"].includes(action)||
    (action==="dates"&&(!isUuid(body.subscription)||![body.start,body.end,body.oldStart,body.oldEnd].every(isCalendarDate)||body.start>=body.end))||
    (action==="void"&&!isUuid(body.invoice)))
    return Response.json({error:"راجع التواريخ واكتب سبب العملية."},{status:400});
  try{
    assertWriteAccess();
    const response=await supabaseRest("rpc/ko_member_action",{method:"POST",body:JSON.stringify({
      p_member:id,p_actor:auth.session!.id,p_action:action,p_reason:reason,p_code:text(body.code,180),
      p_sub:action==="dates"?body.subscription:null,p_invoice:action==="void"?body.invoice:null,
      p_start:action==="dates"?body.start:null,p_end:action==="dates"?body.end:null,
      p_previous_start:action==="dates"?body.oldStart:null,p_previous_end:action==="dates"?body.oldEnd:null
    })});
    const result=await response.json();
    if(response.ok)return Response.json(result);
    if(result.message==="Denied")return outsideDepartment();
    const errors:Record<string,string>={
      "Financial history":"يوجد سجل مالي أو حجز مرتبط. استخدم الأرشفة لحفظ السجل.",
      Photos:"توجد صور مرتبطة بالملف. استخدم الأرشفة أو أزل الصور أولاً.",
      "Month closed":"لا يمكن إلغاء فاتورة من شهر مقفل.",
      "Membership frozen":"استأنف الاشتراك قبل تعديل الفترة.",
      Code:"اكتب رمز المتدرب كما يظهر في الملف.",Paid:"لا يمكن إلغاء فاتورة مسدّدة كلياً أو جزئياً.",
      Overlap:"هذه المدة تتداخل مع اشتراك آخر. راجع الفترات والفواتير أولاً."
    };
    return Response.json({error:errors[result.message]||"تعذر تنفيذ العملية. حدّث الملف وراجع السجلات المرتبطة."},{status:409});
  }catch{return Response.json({error:"تعذّر الاتصال. حدّث الملف للتحقق."},{status:503});}
}
