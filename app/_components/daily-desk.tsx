"use client";
import Link from "next/link";
import { FormEvent,useEffect,useState } from "react";
import { money } from "./admin-shell";
import type { FinanceAccount } from "./finance-entry-forms";

type Day={counts:{at:string;amount:number;note:string}[];original_count:number|null;id:string;unit:string;business_day:string;opened_at:string;closed_at:string|null;opening:number;expected:number;counted:number;explanation:string;received_at:string|null};
type Pay={remaining:number;paid_total:number;employee:string;salary_month:string;amount:number;full_name:string;voucher:string|null;voucher_number:string};
type State={today:string;days:Day[];balances:{unit:string;balance:number}[];salaries:Pay[]};
const labels:Record<string,string>={office:"الإدارة",men:"الشباب",women:"النساء"};
const time=(value:string|null)=>value?new Date(value).toLocaleString("ar-SY-u-nu-latn",{timeZone:"Asia/Damascus",dateStyle:"short",timeStyle:"medium"}):"—";

export function DailyDesk({admin,accounts,payroll,refresh,revision}:{admin:boolean;accounts:FinanceAccount[];payroll:boolean;refresh:()=>void;revision:number}) {
 const [state,setState]=useState<State>();
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [message,setMessage]=useState("");
 const [month,setMonth]=useState("");
 const [employee,setEmployee]=useState("");
 useEffect(()=>{
  let alive=true;
  fetch("/api/finance/cashboxes",{cache:"no-store"}).then(async r=>{
    if(!r.ok) throw Error();
    const data:State=await r.json();
    if(alive){setState(data);setMonth(m=>m||data.today.slice(0,7));setEmployee(id=>id||data.salaries[0]?.employee||"");}
  }).catch(()=>{if(alive)setError("تعذر تحميل السجل. حدّث الصفحة.");});
  return ()=>{alive=false};
 },[revision]);
 async function run(body:Record<string,unknown>,question?:string){
   if(busy||(question&&!window.confirm(question)))return;
   setBusy(true);setMessage("");setError("");
   try{
    const r=await fetch("/api/finance/cashboxes",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    const data=await r.json();
    if(!r.ok)throw Error(data.error);
    setMessage(data.result.voucher_number?"تم حفظ السند "+data.result.voucher_number:"تم تسجيل العملية.");
    refresh();
   }catch(e){setError(e instanceof Error?e.message:"تعذر الحفظ");}finally{setBusy(false);}
 }
 if(!state)return <p>{error||"جارٍ تحميل السجل…"}</p>;
 const {days,balances,salaries,today}=state;
 const employees=Array.from(new Map(salaries.map(p=>[p.employee,p])).values());
 const selected=employees.find(p=>p.employee===employee);
 const entry=salaries.find(p=>p.employee===employee&&p.salary_month===month+"-01");
 const paid=entry?.voucher;
 const remaining=entry?.remaining??selected?.amount??0;
 function salary(e:FormEvent<HTMLFormElement>){
   e.preventDefault();
   const account=new FormData(e.currentTarget).get("account");
   void run({action:"salary",employee,month,account},"تأكيد صرف راتب "+selected?.full_name+" عن "+month+" بقيمة "+money(remaining)+"؟");
 }
 return <section className="panel finance-entry">
 <h2>{payroll?"سند صرف راتب":"الإقفال اليومي · توقيت دمشق"}</h2>
 {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 {payroll?<>
 <p>يُحتسب الراتب في أول شهر الاستحقاق. يخرج النقد بتاريخ الصرف فقط.</p>
 {admin&&<form className="data-form" onSubmit={salary}>
 <label>الموظف<select required value={employee} onChange={e=>setEmployee(e.target.value)}>{employees.map(p=><option key={p.employee} value={p.employee}>{p.full_name}</option>)}</select></label>
 <label>شهر الراتب وسنته<input required type="month" min="2000-01" max={today.slice(0,7)} value={month} onChange={e=>setMonth(e.target.value)}/></label>
 <label>الصرف من<select required name="account">{accounts.filter(a=>["CASH-MAIN","BANK-MAIN","WALLET-MAIN"].includes(a.code)).map(a=><option value={a.id} key={a.id}>{a.code==="CASH-MAIN"?"نقد الإدارة · "+money(balances.find(x=>x.unit==="office")?.balance||0):a.name}</option>)}</select></label>
 {paid?<Link href={"/dashboard/finance/vouchers/"+paid}>مدفوع · عرض السند</Link>:<button className="primary-button" disabled={busy||!selected}>صرف {money(remaining)}</button>}
 </form>}
 {salaries.map(p=><div className="finance-account" key={p.employee+p.salary_month}><span>{p.full_name} · {p.salary_month.slice(0,7)}<small>الراتب {money(p.amount)} · المدفوع {money(p.paid_total)} · المتبقي {money(p.remaining)}</small></span>{p.voucher?<Link href={"/dashboard/finance/vouchers/"+p.voucher}>{p.voucher_number}</Link>:<b>مستحق</b>}</div>)}
 </>:<>
 <p>افتح الصندوق يدوياً أو بأول حركة نقدية. بعد الإقفال يتوقف التسجيل النقدي حتى اليوم التالي. استلام الإدارة ينقل العهدة فقط.</p>
 {balances.map(({unit,balance})=>{
  const d=days.find(row=>row.unit===unit);
  return <article key={unit} className="panel">
   <h3>{labels[unit]} · {money(balance)}</h3>
   {d&&<p>الفتح {time(d.opened_at)} · {d.closed_at?"الإقفال "+time(d.closed_at):"مفتوح"}</p>}
   {(admin||unit!=="office"&&balances.length===1)&&(!d||d.closed_at&&d.business_day!==today)&&<button disabled={busy} className="primary-button" onClick={()=>run({action:"open",unit})}>فتح صندوق {labels[unit]}</button>}
   {d&&!d.closed_at&&(admin||balances.length===1)&&<form className="data-form" onSubmit={e=>{
     e.preventDefault();const f=new FormData(e.currentTarget);const counted=Number(f.get("counted"));
     void run({action:"close",unit,id:d.id,counted,note:f.get("note")},"إقفال صندوق "+labels[unit]+" بمبلغ "+money(counted)+"؟ الفرق "+money(counted-balance));
   }}>
    <label>النقد المعدود<input required type="number" min="0" step="0.01" name="counted"/></label>
    <label>سبب الفرق إن وجد<input name="note" maxLength={500}/></label>
    <button disabled={busy} className="primary-button">إقفال الصندوق</button>
   </form>}
   {d?.closed_at&&!d.received_at&&<>
    <p>المتوقع {money(d.expected)} · {d.counts.length ? "آخر عدّ "+money(d.counted) : "بانتظار العدّ الفعلي"}</p>
    {!!d.counts.length&&d.counted!==d.expected&&<p role="alert">فرق {money(d.counted-d.expected)} · راجع الجرد قبل التسليم</p>}
    {(admin||balances.length===1)&&<details open={!d.counts.length}>
     <summary>تسجيل العدّ الفعلي أو إعادة الجرد</summary>
     <form className="data-form" onSubmit={e=>{
       e.preventDefault();const f=new FormData(e.currentTarget);const counted=Number(f.get("counted"));
       void run({action:"recount",unit,id:d.id,counted,note:f.get("note")},"تأكيد عدّ "+money(counted)+" فعلياً؟ الفرق "+money(counted-d.expected));
     }} key={d.id+d.counts.length}>
      <label>المبلغ بعد العدّ<input type="number" name="counted" required min="0" step="0.01"/></label>
      <label>سبب الفرق أو التصحيح<input name="note" maxLength={500}/></label>
      <button className="secondary-button" disabled={busy}>حفظ الجرد</button>
     </form>
    </details>}
    {admin&&unit!=="office"&&d.counts.length>0&&d.counted>0&&d.counted===d.expected&&<form className="data-form" onSubmit={e=>{
      e.preventDefault();const counted=Number(new FormData(e.currentTarget).get("received"));
      void run({action:"receive",unit,id:d.id,counted},"هل استلمت فعلياً "+money(counted)+" من "+labels[unit]+"؟");
    }}>
     <label>النقد المستلم فعلياً<input type="number" min="0.01" step="0.01" required name="received"/></label>
     <button disabled={busy} className="primary-button">تأكيد استلام الإدارة</button>
    </form>}
   </>}
  </article>;
 })}
 <h3>سجل الفتح والإقفال · آخر 120 جلسة</h3>
 {days.map(d=><div key={d.id} className="finance-account"><span>{labels[d.unit]} · {d.business_day}
 <small>فتح {time(d.opened_at)} بمبلغ {money(d.opening)}</small>
 <small>إقفال {time(d.closed_at)} {d.received_at&&" · استلام "+time(d.received_at)}</small>
 {d.closed_at&&<small>المتوقع {money(d.expected)} {d.original_count!=null&&" · رقم الإقفال السابق "+money(d.original_count)} {d.explanation}
 {d.counts.map((c,i)=><small key={i}>{time(c.at)} · المعدود {money(c.amount)} · الفرق {money(c.amount-d.expected)} {c.note}</small>)}</small>}</span>
 <b>{!d.closed_at?"مفتوح":!d.received_at&&!d.counts.length?"بانتظار العدّ":d.counted!==d.expected?"فرق للمراجعة":d.received_at?"تم الاستلام":"مقفل"}</b></div>)}
 </>}
 </section>;
}
