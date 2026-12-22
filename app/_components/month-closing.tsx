"use client";
import { useState,useEffect,type FormEvent } from "react";
type Entry={id:number;closed:boolean;reason:string;at:string;actor:string;net:number};
type State={canManage:boolean;complete:boolean;history:Entry[]};
const when=(value:string)=>new Date(value).toLocaleString("ar-SY-u-nu-latn",{timeZone:"Asia/Damascus",dateStyle:"medium",timeStyle:"short"});

export function MonthClosing({month,onSaved}:{month:string;onSaved:()=>void}) {
  const [data,setData]=useState<State|null>(null);
  const [error,setError]=useState("");
  const [editing,setEditing]=useState(false);
  const [saving,setSaving]=useState(false);
  const current=data?.history[0];
  const closed=!!current?.closed;
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/finance/months?month="+month,{cache:"no-store",signal:controller.signal})
      .then(async r=>{if(!r.ok)throw new Error();return r.json();})
      .then(v=>{if(!controller.signal.aborted)setData(v);})
      .catch(()=>{if(!controller.signal.aborted)setError("تعذّر تحميل حالة الإقفال. حدّث التقرير.");});
    return ()=>controller.abort();
  },[month]);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(saving||!data?.canManage||!data.complete)return;
    const reason=String(new FormData(event.currentTarget).get("reason")||"").trim();
    if(closed&&!reason){setError("اكتب سبب إعادة فتح الشهر.");return;}
    setSaving(true);setError("");
    try {
      const r=await fetch("/api/finance/months",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({month,closed:!closed,reason,version:current?.id??0})});
      const result=await r.json();
      if(!r.ok){setError(result.error||"لم يتم الحفظ.");return;}
      onSaved();
    } catch {setError("تعذّر تأكيد النتيجة. حدّث التقرير قبل إعادة المحاولة.");}
    finally {setSaving(false);}
  }
  return <article className="ko-month">
    {data && <><div className="mg-row">
      <strong>شهر <bdi>{month}</bdi> · {closed?"مقفل":data.complete?"مفتوح":"جارٍ"}</strong>
      {closed && <span>الصافي عند الإقفال <bdi>{Number(current.net).toLocaleString("ar-SY-u-nu-latn")}</bdi> ل.س</span>}
      {!data.complete && <span>يتاح الإقفال بعد انتهاء الشهر بتوقيت دمشق.</span>}
      {data.canManage && data.complete && !editing && <button className="secondary-button" onClick={()=>setEditing(true)}>
        {closed?"إعادة فتح الشهر":"إقفال الشهر"}</button>}
    </div>
    {editing && <form onSubmit={submit}>
      <p>{closed?"إعادة الفتح تسمح بتعديل الحركات المالية لهذا الشهر وتُسجّل باسمك.":"سيُحفظ صافي الشهر وتُمنع إضافة الحركات إليه أو تعديلها أو حذفها. يبقى تحصيل الفواتير في شهر مفتوح متاحاً. الإقفال لا يوزّع الأرباح."}</p>
      <label>{closed?"سبب إعادة الفتح":"ملاحظة الإقفال (اختيارية)"}<input name="reason" maxLength={500} required={closed}/></label>
      <button className="primary-button" disabled={saving}>{saving?"جارٍ الحفظ…":closed?"تأكيد إعادة الفتح":"تأكيد إقفال "+month}</button>
      <button type="button" className="secondary-button" disabled={saving} onClick={()=>{setEditing(false);setError("");}}>إلغاء</button>
    </form>}
    {current && <details><summary>سجل الشهر · آخر إجراء {when(current.at)}</summary>
      {data.history.map(h=><div key={h.id} className="mg-row"><b>{h.closed?"إقفال":"إعادة فتح"} · {h.actor}</b><span>{when(h.at)}</span>{h.reason && <span>{h.reason}</span>}</div>)}
    </details>}</>}
    {error && <p role="alert">{error}</p>}
    {!data && !error && <span>جارٍ التحقق من حالة الشهر…</span>}
  </article>;
}
