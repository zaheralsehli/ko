"use client";
import {useState} from "react";

export async function postMember(path:string,body:Record<string,unknown>,key:string){
  const send=(confirmPending:boolean)=>fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({...body,idempotencyKey:key,confirmPending})});
  const response=await send(false);
  if(response.status===409 && (await response.clone().json()).pending &&
    window.confirm("توجد فاتورة معلقة. لتسديدها اختر إلغاء واذهب للمدفوعات. هل تريد إصدار فاتورة جديدة رغم ذلك؟")) return send(true);
  return response;
}
const names={archive:"أرشفة المتدرب",restore:"استعادة المتدرب",delete:"حذف نهائي",dates:"تعديل التواريخ",void:"إلغاء الفاتورة غير المدفوعة"};
export function Manage({id,action,code,invoice,sub}:{id:string;action:keyof typeof names;code?:string;invoice?:string;sub?:{id:string;start_date:string;end_date:string}}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  return <details style={{marginBlock:12}}>
    <summary style={{cursor:"pointer",color:"#972916",fontWeight:700}}>{names[action]}</summary>
    <form className="form-grid" onSubmit={async e=>{
      e.preventDefault();
      if(busy||!confirm("تأكيد عملية "+names[action]+"؟"))return;
      const fields=Object.fromEntries(new FormData(e.currentTarget));
      setBusy(true);
      try{
        const res=await fetch("/api/members/"+id+"/manage",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({...fields,action,invoice,subscription:sub?.id,oldStart:sub?.start_date,oldEnd:sub?.end_date})});
        if(!res.ok){setError((await res.json()).error);return;}
        if(action==="archive"||action==="delete")location.assign("/members");
        else location.replace("/members/"+id+(action==="dates"||action==="void"?"?tab=subscription":""));
      }catch{setError("تعذر الاتصال. حدّث الملف للتحقق.");}finally{setBusy(false);}
    }}>
      {sub&&<><label>بداية الاشتراك<input type="date" name="start" required defaultValue={sub.start_date}/></label>
        <label>نهاية الاشتراك<input type="date" name="end" required defaultValue={sub.end_date}/></label>
        <small>التصحيح يحفظ المبلغ وتاريخ القبض كما هما.</small></>}
      {action==="archive"&&<p>يتوقف دخول المتدرب ويختفي من القائمة مع حفظ سجله المالي.</p>}
      {action==="delete"&&<label>الحذف لا يمكن التراجع عنه ويتطلب ملفاً بلا سجل مالي. اكتب {code}<input required name="code"/></label>}
      <label>سبب العملية<input name="reason" required maxLength={300}/></label>
      <button className="secondary-button" disabled={busy}>{busy?"جارٍ الحفظ…":names[action]}</button>
      {error&&<p role="alert">{error}</p>}
    </form>
  </details>;
}
