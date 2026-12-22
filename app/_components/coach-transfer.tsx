import { useState } from "react";
import { money } from "./admin-shell";

type Options={
  coaches:{id:string;full_name:string}[];
  courses:{id:string;coach_id:string;name:string;schedule:string;monthly_price:number}[];
  history:{id:string;from_name:string;to_name:string;course_name:string;reason:string;transferred_at:string}[];
};
type Props={
  member:string; from:string; name:string; frozen:boolean; saving:boolean; activeCount:number;
  onMove:(body:{from:string;to:string;course:string;reason:string})=>void;
};

export function CoachTransfer({member,from,name,frozen,saving,activeCount,onMove}:Props){
  const [data,setData]=useState<Options|null>(null);
  const [error,setError]=useState("");
  const [to,setTo]=useState("");
  const [course,setCourse]=useState("");
  const [loading,setLoading]=useState(false);
  const target=data?.courses.find(c=>c.id===course && c.coach_id===to);
  async function load(){
    setLoading(true);setError("");
    try{
      const response=await fetch(`/api/members/${member}/transfer`,{cache:"no-store"});
      if(!response.ok)throw new Error();
      setData(await response.json());
    }catch{setError("تعذّر تحميل خيارات النقل. حاول مجدداً.");}
    finally{setLoading(false);}
  }
  return <article className="panel">
    <h2>نقل المتدرب بين الكباتن</h2>
    <p>الكابتن الحالي · {name}</p>
    {!data && <button className="secondary-button" disabled={loading} onClick={load}>
      {loading?"جارٍ التحميل…":"خيارات النقل والسجل"}</button>}
    {error && <p role="alert">{error}</p>}
    {data && (frozen ? <p>استأنف الاشتراك قبل النقل.</p> : !data.coaches.length ?
      <p>لا يوجد كابتن آخر في القسم لديه دورة نشطة.</p> :
      <form className="data-form" onSubmit={e=>{
        e.preventDefault();
        const reason=String(new FormData(e.currentTarget).get("reason")||"").trim();
        if(!reason || !target)return;
        if(confirm(`تأكيد النقل من ${name} إلى ${data.coaches.find(c=>c.id===to)?.full_name} ضمن دورة ${target.name}؟ تبقى الفواتير القديمة للكابتن الأصلي.`))
          onMove({from,to,course,reason});
      }}>
        <label>الكابتن الجديد<select required value={to} onChange={e=>{setTo(e.target.value);setCourse("");}}>
          <option value="">اختر من نفس القسم</option>
          {data.coaches.map(c=><option key={c.id} value={c.id}>{c.full_name}</option>)}
        </select></label>
        <label>الدورة والتوقيت<select required disabled={!to} value={course} onChange={e=>setCourse(e.target.value)}>
          <option value="">اختر الدورة</option>
          {data.courses.filter(c=>c.coach_id===to).map(c=><option key={c.id} value={c.id}>{c.name} · {c.schedule}</option>)}
        </select></label>
        <label>سبب النقل<input required name="reason" maxLength={300} pattern=".*[^ ].*" /></label>
        <div className="term-summary">
          <span>{activeCount ? `سيتم نقل الاشتراكات السارية وبانتظار الدفع (${activeCount}) دون تغيير تواريخ الانتهاء.` : "سيتغير الكابتن دون إنشاء اشتراك أو دفعة."}</span>
          <span>تبقى عمولات الفواتير القديمة وأقساطها للكابتن الأصلي. التجديد التالي للكابتن الجديد.</span>
          {target && <strong>سعر الشهر عند التجديد · {Number(target.monthly_price)>0?money(target.monthly_price):"يُحدّد يدوياً"}</strong>}
        </div>
        <button className="primary-button" disabled={saving||!target}>مراجعة النقل وتأكيده</button>
      </form>)}
    {data && data.history.length>0 && <details><summary>سجل النقل</summary>
      {data.history.map(h=><p key={h.id}>{new Date(h.transferred_at).toLocaleString("ar-SY-u-nu-latn",{timeZone:"Asia/Damascus"})} · من {h.from_name} إلى {h.to_name} · {h.course_name} · {h.reason}</p>)}
    </details>}
  </article>;
}
