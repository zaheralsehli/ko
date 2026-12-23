"use client";
import {useState,useEffect,useRef} from "react";
type Choice={coach:string;name:string;course:string;schedule:string;days:number[]};
type Data={today:string;options:Choice[];items:{id:string;day:string;name:string;schedule:string|null}[]};
function label(day:string){
 return new Date(day+"T00:00Z").toLocaleDateString("ar-SY-u-nu-latn",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"UTC"});
}
export function ClassBreaks({manage=false}:{manage?:boolean}){
 const [data,setData]=useState<Data>(),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [chosen,setChosen]=useState(""),[date,setDate]=useState(""),[slot,setSlot]=useState("");
 const seq=useRef(0),writing=useRef(false);
 async function refresh(body?:object){
  if(writing.current)return;
  const id=++seq.current;
  if(body){writing.current=true;setBusy(true)}
  try{
   const r=await fetch("/api/class-breaks",{cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
   const d=await r.json();
   if(seq.current!==id)return;
   if(!r.ok){if(r.status===401||r.status===403)setData(undefined);setError(d.error||"تعذّر تحديث تنبيهات الحصص.");return}
   setData(d);setError("");
   if(body)setSlot("");
  }catch{if(seq.current===id)setError("تعذّر تحديث تنبيهات الحصص. تحقق من الاتصال.")}
  finally{if(body){writing.current=false;setBusy(false)}}
 }
 useEffect(()=>{
  const load=()=>{if(!document.hidden)void refresh()};
  load();const timer=setInterval(load,60000);
  document.addEventListener("visibilitychange",load);
  return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",load)};
 },[]);
 const options=data?.options??[],coach=chosen||options[0]?.coach,day=date||data?.today||"";
 const matches=options.filter(o=>o.coach===coach&&o.days.includes(new Date(day+"T00:00Z").getUTCDay()));
 const selected=matches.find(o=>o.course===slot);
 if(!error&&!data?.items.length&&!(manage&&options.length))return null;
 return <aside style={{marginBlock:"12px",display:"grid",gap:10}} aria-label="تنبيهات الحصص">
 {error&&<div role="alert">{error} <button className="secondary-button" onClick={()=>refresh()}>تحديث</button></div>}
 <div aria-live="polite">{data?.items.map(i=><div key={i.id} style={{padding:14,background:"#fff1d8",color:"#48210d",borderRight:"4px solid #ae4222",borderRadius:10,marginBottom:6}}>
 <strong>{i.schedule?"الحصة ملغاة":"جميع حصص الكابتن ملغاة"} · {i.name}</strong>
 <div>{label(i.day)} {i.schedule&&<> · {i.schedule}</>}</div>
 {manage&&options.length>0&&<button className="secondary-button" disabled={busy} onClick={()=>{if(confirm("إعادة الحصة وإزالة تنبيه التعطيل؟"))void refresh({op:"withdraw",target:i.id})}}>تراجع عن التعطيل</button>}
 </div>)}</div>
 {manage&&options.length>0&&<details style={{background:"#fffcf7",padding:14,borderRadius:12,color:"#382619"}}>
 <summary style={{cursor:"pointer",fontWeight:700}}>تعطيل حصة أو يوم كامل</summary>
 <form style={{display:"grid",gap:10,marginTop:12,maxWidth:480}} onSubmit={e=>{
 e.preventDefault();
 if(matches.length&&slot&&confirm([matches[0].name,label(day),selected?.schedule||"يوم كامل","نشر التنبيه للمعنيين؟"].join("\n")))void refresh({op:"publish",target:coach,day,slot:selected?.course??null});
 }}>
 <label>الكابتن<select style={{width:"100%"}} value={coach} onChange={e=>{setChosen(e.target.value);setSlot("")}}>{Array.from(new Map(options.map(o=>[o.coach,o.name]))).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
 <label>التاريخ بتوقيت دمشق<input style={{width:"100%"}} type="date" required min={data?.today} value={day} onChange={e=>{setDate(e.target.value);setSlot("")}}/></label>
 <label>موعد التعطيل<select style={{width:"100%"}} required value={slot} onChange={e=>setSlot(e.target.value)}>
 <option value="">{matches.length?"اختر الموعد":"لا توجد حصص مجدولة بهذا التاريخ"}</option>
 {!!matches.length&&<option value="all">جميع حصص الكابتن بهذا اليوم</option>}
 {matches.filter(o=>/\d+:\d+/.test(o.schedule)).map(o=><option key={o.course} value={o.course}>{o.schedule}</option>)}</select></label>
 <small>تنبيه داخل التطبيق فقط. تعطيل حصة واحدة يشمل المسجّلين بموعدها حصراً. لا تتغير مدة الاشتراك.</small>
 <button className="primary-button" disabled={busy||!matches.length||(!selected&&slot!=="all")}>نشر تنبيه التعطيل</button>
 </form></details>}
 </aside>
}

