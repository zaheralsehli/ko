"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {clubDate,clubWeek} from "@/lib/club-date";
import {money} from "./admin-shell";
import {useFinanceSubmission} from "./finance-entry-forms";
import {MonthClosing} from "./month-closing";
import styles from "./thursday.module.css";

type Sheet={
 start:string;end:string;through:string;pct:number|null;earned:number|null;paid:number;impact:number;
 menIn:number;menOut:number;box:number;balance:number;cash:string;coach:string;
 canPay:boolean;admin:boolean;closed:boolean;approved:boolean;overlap:boolean;
 figures:null|{gross:number;refunds:number;expenses:number;payroll:number;commissions:number;net:number;vault:number};
 logs:{number:string;day:string;amount:number}[];
 settlement:null|{name:string;opening:number;paid:number;cuts:number;share:number|null}[];
};
const rounded=(n:number)=>Math.round(n*100)/100;
function Metric({label,value}:{label:string;value:number}){
 return <span>{label}<b>{money(value)}</b></span>;
}
export function Thursday({refresh,revision}:{refresh:()=>void;revision:number}){
 const today=clubDate();
 const [month,mode]=useState(false);
 const [date,setDate]=useState(today);
 const [data,set]=useState<Sheet>();
 const [error,fail]=useState("");
 const [amount,change]=useState("");
 const [notice,tell]=useState("");
 const {submit,busy,error:submitError}=useFinanceSubmission();
 const start=month?date.slice(0,7)+"-01":clubWeek(date).start;
 const url="/api/finance/thursday?start="+start+"&mode="+(month?"month":"week");
 useEffect(()=>{
   const controller=new AbortController();
   fetch(url,{cache:"no-store",signal:controller.signal}).then(async r=>{
     const result=await r.json();
     if(!r.ok)throw Error(result.error);
     if(!controller.signal.aborted){set(result);fail("");}
   }).catch(e=>{if(!controller.signal.aborted)fail(e.message);});
   return ()=>controller.abort();
 },[url,revision]);
 function choose(day:string,monthly:boolean){
   if(!day||day>today)return;
   setDate(day);mode(monthly);tell("");change("");fail("");
 }
 const d=data?.start===start && !!data.settlement===month?data:undefined;
 const f=d?.figures;
 const remainder=rounded((d?.earned??0)-(d?.paid??0));
 const valid=!!d&&d.earned!==null&&d.pct!==null;
 const summary=d?[`KO · ${month?"تسوية الشهر":"جرد الخميس"} · فهد الأبطح`,
   `${start} — ${d.through}`,`الحصة ${month&&d.approved?"المعتمدة":"التقديرية"} ${d.pct}% · ${money(d.earned)}`,
   `المسحوب خلال الفترة ${money(d.paid)}`,`${remainder<0?"زيادة مسحوبة":"فرق الفترة"} ${money(Math.abs(remainder))}`,
   "التسوية النهائية حسب حساب الشركاء الشهري."].join("\n"):"";
 return <article className={`panel full ${styles.sheet}`}>
  <h2>{month?"التسوية الشهرية":"جرد الخميس"} · فهد الأبطح</h2>
  <div className={styles.tools}>
    <button className="secondary-button" aria-pressed={!month} onClick={()=>choose(today,false)}>جرد الخميس</button>
    <button className="secondary-button" aria-pressed={month} onClick={()=>choose(today,true)}>التسوية الشهرية</button>
    <label>{month?"الشهر":"اختر يوماً من الأسبوع"}
     <input lang="en" type={month?"month":"date"} value={month?date.slice(0,7):date}
       max={month?today.slice(0,7):today} onChange={e=>e.target.value&&choose(e.target.value+(month?"-01":""),month)}/>
    </label>
    {!month&&<button className="secondary-button" onClick={()=>choose(clubWeek(date,-1).start,false)}>الأسبوع السابق</button>}
    <button className="secondary-button" onClick={refresh}>تحديث الجرد</button>
  </div>
  {error?<p role="alert">{error}</p>:!d?<p>جارٍ تحميل الجرد…</p>:<>
    <p>{month?"الشهر":"السبت إلى الخميس"} · {d.start} — {d.end} · الحركات حتى {d.through}</p>
    <p>فهد شريك في صافي ربح النادي. لا توجد عمولة تدريب إضافية. السلفة تخفّض رصيده ولا تُخصم من الربح كمصروف.</p>
    <div className={styles.metrics}>
      <Metric label="دخل الشباب" value={d.menIn}/><Metric label="مصروف تشغيل الشباب" value={d.menOut}/>
      {valid&&<Metric label="أثر مصاريف الشباب على حصة فهد" value={d.impact}/>}
      {f&&<>
       <Metric label="دخل النادي" value={f.gross}/><Metric label="الاستردادات" value={f.refunds}/>
       <Metric label="تشغيل النادي بعد التخصيص" value={f.expenses}/><Metric label={month?"رواتب الشهر":"مخصص الرواتب حتى اليوم"} value={f.payroll}/>
       <Metric label="عمولات التدريب" value={f.commissions}/><Metric label="صافي النادي" value={f.net}/>
      </>}
      {valid&&<Metric label={`حصة فهد ${d.pct}% · ${month&&d.approved?"معتمدة":"تقديرية"}`} value={d.earned!}/>}
      <Metric label="المسحوب خلال الفترة" value={d.paid}/>
      {valid&&<Metric label={remainder<0?"زيادة على حصة الفترة":"المتبقي من الفترة قبل الترحيل"} value={Math.abs(remainder)}/>}
    </div>
    {!valid&&<p role="alert">راجع تاريخ سريان نسبة الشريك قبل اعتماد التقدير.</p>}
    {!month&&<p>التقدير بعد مصاريف النادي والعمولات والرواتب موزّعة على أيام الشهر. حركة الجمعة تدخل في التسوية الشهرية. كل أسبوع مستقل عن الرصيد المرحّل.</p>}
    <details><summary>سجل الدفعات ({d.logs.length})</summary>
     {d.logs.map(l=><p key={l.number}>{l.day} · {l.number} · {money(l.amount)}</p>)}
    </details>
    {month&&<>
      <h3>رصيد كل شريك بعد السلف</h3>
      <p>{d.overlap?"يوجد توزيع متداخل. يظهر المعتمد فقط، راجع فترات التوزيع.":d.approved?"تم اعتماد التوزيع.":d.closed&&f&&f.net<=0?"الشهر مقفل دون ربح قابل للتوزيع.":"الأرقام تقديرية حتى الإقفال والاعتماد. تُحجز رواتب الشهر كاملة."}</p>
      {d.settlement?.map(s=>{
       const net=rounded(s.opening+(s.share??0)-s.paid-s.cuts);
       return <section key={s.name} className={styles.line}><b>{s.name}</b>
        <p>مرحّل {money(s.opening)} · حصة {s.share===null?"غير محددة":money(s.share)} · مسحوب {money(s.paid)} · حسميات {money(s.cuts)}</p>
        {s.share!==null&&<b>{net<0?"سلفة تُرحّل عليه":"متبقٍ له"} {money(Math.abs(net))}</b>}</section>;
      })}
      {d.admin&&d.end<today&&<>
       <MonthClosing key={start+revision} month={start.slice(0,7)} onSaved={refresh}/>
       {d.closed&&!d.approved&&!d.overlap&&f&&f.net>0&&<button className="primary-button" disabled={busy} onClick={async()=>{
        if(confirm("اعتماد حصص جميع الشركاء لشهر "+start.slice(0,7)+" وتطبيق السلف المسجلة دون صرف نقدي؟")&&await submit(url,{confirm:start})){
          tell("تم اعتماد الحصص وتحديث أرصدة الشركاء.");refresh();
        }
       }}>اعتماد تسوية جميع الشركاء</button>}
      </>}
    </>}
    <h3>النقد الحالي</h3>
    <div className={styles.metrics}><Metric label="صندوق الشباب الآن" value={d.box}/>
     {f&&<Metric label="خزنة الإدارة الآن" value={f.vault}/>}
     <Metric label={d.balance<0?"سلفة على فهد قبل التقديرات":"رصيد فهد المعتمد حالياً"} value={Math.abs(d.balance)}/>
    </div>
    {d.canPay&&<form className={styles.line} onSubmit={async e=>{
     e.preventDefault();if(busy)return;
     const n=Number(amount);
     if(!confirm(`صرف ${money(n)} لفهد من صندوق الشباب؟${n>remainder?" المبلغ يتجاوز المتبقي التقديري.":""} ستخصم الدفعة من رصيده عند التسوية.`))return;
     if(await submit("/api/finance/coaches/payout",{coachId:d.coach,sourceAccountId:d.cash,amount:n,kind:"advance",method:"نقدي",note:"دفعة جرد الخميس "+d.end})){
       tell("تسجّلت دفعة فهد من صندوق الشباب.");change("");refresh();
     }
    }}>
     <label>دفعة فهد الفعلية اليوم<input type="number" name="advance" value={amount} required min="0.01" step="0.01" max={d.box} onChange={e=>change(e.target.value)}/></label>
     {valid&&remainder>0&&<button type="button" className="secondary-button" onClick={()=>change(String(Math.min(remainder,d.box)))}>استخدام المتبقي ضمن النقد المتاح</button>}
     <p>المتوقع تسليمه للخزنة بعد الدفعة {money(rounded(d.box-Number(amount)))}</p>
     <button className="primary-button" disabled={busy||d.box<=0}>تسجيل سلفة لفهد</button>
    </form>}
    <p>بعد صرف فهد، عُدّ المتبقي وأقفل صندوق الشباب. ينتقل النقد للخزنة عند تأكيد الإدارة استلامه فعلياً.</p>
    <div className={styles.tools}>
      <Link className="secondary-button" href="/dashboard/finance/cashboxes">الجرد وتسليم الخزنة</Link>
      {d.admin&&<Link className="secondary-button" href="/dashboard/finance/partners">سحب زاهر السحلي أو المستثمر من الخزنة</Link>}
      <button className="secondary-button" onClick={()=>window.print()}>طباعة الجرد</button>
      {valid&&!d.overlap&&<a className="secondary-button" target="_blank" rel="noreferrer" href={"https://wa.me/?text="+encodeURIComponent(summary)}>مشاركة كشف فهد عبر واتساب</a>}
    </div>
  </>}
  {notice&&<p role="status">{notice}</p>}{submitError&&<p role="alert">{submitError}</p>}
 </article>;
}
