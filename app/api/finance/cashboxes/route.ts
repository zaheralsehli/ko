import { isUuid, text } from "@/lib/api-utils";
import { clubDate, isCalendarDate } from "@/lib/club-date";
import { requireRole, requireBilling, outsideDepartment } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";

export async function GET(request: Request) {
  const auth = await requireRole(request, ["admin","investor","coach"]);
  if (auth.response) return auth.response;
  const s = auth.session!;
  if (s.role==="coach" && !s.supervisor) return outsideDepartment();
  const filter = s.supervisor ? "&unit=eq."+s.department : "";
  async function read(path:string) {
    const r=await supabaseRest(path);
    if (!r.ok) throw new Error();
    return r.json();
  }
  try {
    const [days, balances, salaries] = await Promise.all([
      read("cash_days?select=*"+filter+"&order=business_day.desc,opened_at.desc&limit=120"),
      read("shift_balances?select=*"+filter),
      s.supervisor ? [] : read("monthly_payroll?select=*&order=salary_month.desc,full_name.asc")
    ]);
    return Response.json({ days,balances,salaries,today:clubDate() });
  } catch { return Response.json({error:"تعذر تحميل الصناديق."},{status:503}); }
}

const errors:Record<string,string> = {
 "Existing day":"يوجد يوم مفتوح أو تم إقفال اليوم بالفعل.",
 "Invalid day":"تحقق من الجلسة والمبلغ المعدود.",
 "Explain difference":"اكتب سبب فرق الجرد قبل الإقفال.",
 "Review required":"أكّد العد الفعلي وطابق مبلغ الاستلام مع أحدث إقفال.",
 "Already paid":"صُرف راتب هذا الشهر مسبقاً.",
 "Approved period":"سبق اعتماد توزيع أرباح هذه الفترة.",
 "Insufficient account balance":"رصيد الحساب غير كافٍ.",
 "Insufficient unit cash":"رصيد الإدارة غير كافٍ. تأكد من استلام النقد من الأقسام.",
 "Cashbox day is closed":"الصندوق مقفل اليوم أو توجد جلسة قديمة مفتوحة."
};

export async function POST(request: Request) {
  const auth=await requireBilling(request);
  if (auth.response) return auth.response;
  const s=auth.session!;
  const b=await request.json().catch(()=>null);
  const invalid=()=>Response.json({error:"تحقق من حقول العملية."},{status:400});
  if (!b) return invalid();
  let rpc="cash_day_action";
  let fields:object;
  if (b.action==="salary") {
    if (s.role!=="admin") return outsideDepartment();
    const date=String(b.month)+"-01";
    if (!isCalendarDate(date)||date>clubDate()||date<"2000-01-01"||!isUuid(text(b.employee))||!isUuid(text(b.account))) return invalid();
    rpc="pay_salary";
    fields={p_actor:s.id,p_employee:b.employee,p_month:date,p_account:b.account};
  } else {
    if (!["open","close","recount","receive"].includes(b.action)||!["office","men","women"].includes(b.unit)) return invalid();
    if (s.supervisor && (s.department!==b.unit||b.action==="receive")) return outsideDepartment();
    if (b.action!=="open"&&!isUuid(text(b.id))) return invalid();
    if (b.action!=="open" && (typeof b.counted!=="number"||!Number.isFinite(b.counted)||b.counted<0||b.counted>999999999999||Number(b.counted.toFixed(2))!==b.counted)) return invalid();
    fields={p_actor:s.id,p_unit:b.unit,p_action:b.action,p_id:b.action==="open"?null:b.id,p_count:b.action!=="open"?b.counted:null,p_note:text(b.note,500)};
  }
  try {
    assertWriteAccess();
    const r=await supabaseRest("rpc/"+rpc,{method:"POST",body:JSON.stringify(fields)});
    const result=await r.json();
    if (r.ok) return Response.json({result});
    if (result.message === "Month closed") return Response.json({error:"الشهر المالي مقفل. راجع الإدارة لإعادة فتحه قبل التعديل."},{status:409});
    return Response.json({error:errors[result.message]||"تعذر اعتماد العملية. راجع البيانات."},{status:409});
  } catch { return Response.json({error:"تعذر تنفيذ العملية."},{status:503}); }
}
