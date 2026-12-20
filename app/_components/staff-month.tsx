"use client";
import {useRef,useState} from "react";
import {money} from "./admin-shell";
import {clubDate} from "@/lib/club-date";

export type Cash={id:string;unit:string;balance:number};
export type Sheet={kind:"salary"|"commission"|"partner";percentage:number|null;earned:number;paid:number;remaining:number;available:number;canPay:boolean;estimated:boolean;partnerId:string|null;lines:{number:string;amount:number;day:string;title:string}[]};

export function basis(s:Sheet){
  const pct=s.percentage==null?"":s.percentage+"٪ ";
  return s.kind==="salary"?"راتب شهري":s.kind==="partner"?pct+"من صافي الربح · "+(s.estimated?"تقديري":"توزيع معتمد"):"عمولة "+pct;
}
export function net(s:Sheet){
  return s.remaining<0?"عليه "+money(-s.remaining):money(s.remaining);
}
export function SheetDetails({sheet:s}:{sheet:Sheet}){
  return <section className="ko-lines">
    <strong>{basis(s)}</strong>
    {s.kind==="partner"&&<p>الحصة المعتمدة تُعرض في شهر نهاية فترة التوزيع. السحوبات حسب تاريخ الصرف وتشمل السلف. التقدير لا يتيح صرف أرباح قبل اعتمادها.</p>}
    {s.kind==="commission"&&<p>المدفوع هو ما سُدّد من عمولات هذا الشهر حتى اليوم، بعد احتساب الاستردادات.</p>}
    {s.kind!=="salary"&&<p>{s.available<0?"رصيد عليه":"الرصيد المعتمد لكل الفترات"} · {money(Math.abs(s.available))}</p>}
    <h3>تفاصيل الدفعات</h3>
    {s.lines.length?s.lines.map((l,i)=><div className="finance-account" key={i}><span>{l.title}<small>{l.day} · {l.number}</small></span><b>{money(l.amount)}</b></div>):<p>لا توجد دفعات لهذا الشهر.</p>}
  </section>;
}
export function Payout({sheet:s,id,name,month,cash,done}:{sheet:Sheet;id:string;name:string;month:string;cash:Cash;done:(msg:string)=>void}){
  const [advance,setAdvance]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const retry=useRef<{draft:string;key:string}|null>(null);
  const admin=cash.unit==="office";
  const salary=s.kind==="salary";
  const partner=s.kind==="partner";
  const full=admin&&salary;
  const box=admin?"الإدارة":cash.unit==="men"?"الشباب":"النساء";
  const max=Math.min(cash.balance,advance?Infinity:Math.max(0,s.available));
  const blocked=max<=0||(full&&max<s.available);
  return <form className="data-form" onSubmit={async e=>{
    e.preventDefault();
    const amount=full?s.available:Number(new FormData(e.currentTarget).get("amount"));
    if(blocked||busy||amount<=0||amount>max)return;
    const label=salary?"راتب "+month:advance?"سلفة على الأرباح":partner?"أرباح معتمدة":"عمولات من الأقدم أولاً";
    if(!confirm(`تأكيد صرف ${money(amount)} إلى ${name} من صندوق ${box} · ${label}؟`))return;
    const draft=JSON.stringify([id,month,amount,label]);
    if(retry.current?.draft!==draft)retry.current={draft,key:crypto.randomUUID()};
    const key=retry.current.key;
    const path=salary?(admin?"cashboxes":"section"):admin&&partner?"partners":"coaches/payout";
    const body=salary?(admin?{action:"salary",month,employee:id,account:cash.id}:{kind:"salary",month:month+"-01",amount,key}):
      admin&&partner?{operation:advance?"advance":"payout",partnerId:s.partnerId,accountId:cash.id,amount,idempotencyKey:key}:
      {coachId:id,amount,sourceAccountId:cash.id,kind:partner?(advance?"advance":"share"):"commission",method:"نقدي",idempotencyKey:key};
    setBusy(true);setError("");
    try{
      const response=await fetch("/api/finance/"+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const result=await response.json();
      if(!response.ok){setError(result.error||"تعذّر الصرف.");return;}
      done("تم تسجيل دفعة "+name+" · "+label);
    }catch{setError("تعذّر التأكد من الحفظ. راجع السندات قبل إعادة المحاولة.");}
    finally{setBusy(false);}
  }}>
    <p>صندوق {box} · المتاح {money(cash.balance)}</p>
    {partner&&<label>نوع الصرف<select value={advance?"advance":"share"} onChange={e=>{setAdvance(e.target.value==="advance");setError("");}}>
      <option value="share">صرف من الرصيد المعتمد</option><option value="advance">سلفة على الأرباح</option>
    </select></label>}
    {advance&&<p>تُخصم السلفة من رصيد الشريك ولو تجاوزت حصته المعتمدة.</p>}
    {!partner&&!salary&&<p>يسدد الصرف أقدم العمولات المستحقة أولاً عبر كل الشهور.</p>}
    {blocked?<p>{cash.balance<=0||full&&max<s.available?"رصيد الصندوق غير كافٍ.":"لا توجد مستحقات معتمدة للصرف."}</p>:<>
      {!full&&<label>المبلغ حتى {money(max)}<input key={String(advance)} name="amount" type="number" min="0.01" max={max} step="0.01" required/></label>}
      <button className="primary-button" disabled={busy}>{full?"تسديد بقية الراتب "+money(s.available):advance?"تسجيل السلفة":"تأكيد الدفعة"}</button>
    </>}
    {error&&<p role="alert">{error}</p>}
  </form>;
}
export const currentMonth=()=>clubDate().slice(0,7);
