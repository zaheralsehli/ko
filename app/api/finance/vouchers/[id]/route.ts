import { requireRole } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";
import { isUuid } from "@/lib/api-utils";
import { voucherScope } from "@/lib/finance-access";

export async function GET(request:Request,{params}:{params:Promise<{id:string}>}) {
  const auth=await requireRole(request,["admin","coach","investor"]); if(auth.response)return auth.response; const {id}=await params;
  if (!isUuid(id)) return Response.json({ error: "معرّف السند غير صالح." }, { status: 400 });
  try {
    const session = auth.session!;
    const scope = await voucherScope(session);
    if (scope === null) return Response.json({ error: "السند غير موجود." }, { status: 404 });
    const fields = "voucher_number,voucher_type,direction,status,amount,currency,occurred_at,title,reason,notes,courses(name),staff(full_name)";
    const select = session.role !== "coach" ? `${fields},category,payment_id,related_voucher_id,members(full_name),invoices(invoice_number),finance_attachments(id,url,file_name),expense_responsibility_allocations(id,allocation_percent,allocation_amount,finance_partners(name))` : fields;
    const response = await supabaseRest(`financial_vouchers?select=${select}&id=eq.${id}${scope}&limit=1`);
    if (!response.ok) throw new Error();
    const [voucher] = await response.json();
    if (!voucher) return Response.json({ error: "السند غير موجود." }, { status: 404 });
    const canReverse = session.role === "admin" && !voucher.payment_id && !voucher.related_voucher_id
      && !["coach_commission", "partner_distribution", "store_sale"].includes(voucher.category);
    return Response.json({ voucher, canReverse });
  }
  catch{return Response.json({error:"Finance voucher is unavailable."},{status:503});}
}

export async function POST(request:Request,{params}:{params:Promise<{id:string}>}) {
  const auth=await requireRole(request,["admin"]); if(auth.response)return auth.response; const {id}=await params;
  if (!isUuid(id)) return Response.json({ error: "معرّف السند غير صالح." }, { status: 400 });
  try {
    assertWriteAccess(); const body=await request.json() as {action?:string;reason?:string};
    if(body.action!=="void" || !body.reason?.trim()) return Response.json({error:"A void reason is required."},{status:400});
    const response=await supabaseRest("rpc/finance_void_voucher",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify({p_voucher_id:id,p_reason:body.reason.trim(),p_actor_id:auth.session!.id})});
    if(!response.ok) {
      const result=await response.json();
      if(result.message==="Month closed") return Response.json({error:"الشهر المالي مقفل. راجع الإدارة لإعادة فتحه قبل التعديل."},{status:409});
      return Response.json({error:"لا يمكن عكس هذا السند."},{status:409});
    }
    return Response.json({reversalVoucherId:await response.json()});
  } catch { return Response.json({error:"Unable to reverse this voucher."},{status:503}); }
}
