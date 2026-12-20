"use client";
import {useEffect,useRef,useState} from "react";
import {money} from "./admin-shell";

type Data={department:string;cash:number;months:{month:string;total:number;paid:number;due:number}[];investor:null|{id:string;name:string;due:number}};
const path="/api/finance/section";
export function SectionDesk({revision,refresh}:{revision:number;refresh:()=>void}){
  const [data,setData]=useState<Data>();
  const [msg,setMsg]=useState("");
  const [month,setMonth]=useState("");
  const [busy,setBusy]=useState(false);
  const retry=useRef<{draft:string;key:string}|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    fetch(path,{signal:controller.signal,cache:"no-store"}).then(async r=>{
      if(!r.ok)throw Error();
      const next=await r.json();
      if(!controller.signal.aborted)setData(next);
    }).catch(()=>{if(!controller.signal.aborted){setData(undefined);setMsg("تعذّر تحميل المستحقات.");}});
    return ()=>controller.abort();
  },[revision]);
  if(!data)return <article className="panel">{msg||"جارٍ تحديث الرصيد…"}</article>;
  const salary=data.months.find(m=>m.month===month)??data.months[0];
  const box=data.department==="men"?"صندوق الشباب":"صندوق النساء";
  function payment(kind:"salary"|"investor",due:number,label:string){
    const limit=Math.min(due,data!.cash);
    return <form className="data-form" key={kind+month+revision} onSubmit={async e=>{
      e.preventDefault();
      if(busy)return;
      const amount=Number(new FormData(e.currentTarget).get("amount"));
      if(amount<=0||amount>limit||!confirm(`تأكيد صرف ${money(amount)} من ${box} · ${label}؟`))return;
      const body=kind==="salary"?{kind,amount,month:salary.month}:{kind,amount,investor:data!.investor!.id};
      const draft=JSON.stringify(body);
      if(retry.current?.draft!==draft)retry.current={draft,key:crypto.randomUUID()};
      setBusy(true);setMsg("");
      try{
        const r=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...body,key:retry.current.key})});
        const result=await r.json();
        if(!r.ok){setMsg(result.error);return;}
        retry.current=null;
        setMsg("تم الصرف · سند "+result.voucher_number);
        setData(undefined);refresh();
      }catch{setMsg("تعذّر التأكد من الحفظ. تحقق من السندات قبل المحاولة.");}finally{setBusy(false);}
    }}>
      {limit>0?<><label>مبلغ الدفعة<input type="number" step="0.01" name="amount" min="0.01" max={limit} required/></label>
        <button className="primary-button" disabled={busy}>{kind==="salary"?"تسجيل دفعة من راتبي":"صرف للمستثمر"}</button></>:<p>{due>0?"لا يوجد نقد متاح في الصندوق.":"لا يوجد مبلغ مستحق للصرف."}</p>}
    </form>;
  }
  return <article className="panel full"><h2>مستحقاتي · {box}</h2><p>النقد المتاح {money(data.cash)}</p>
    {msg&&<p role="status">{msg}</p>}
    {salary&&<><label>شهر الراتب<select value={salary.month} onChange={e=>setMonth(e.target.value)}>
      {data.months.map(m=><option key={m.month} value={m.month}>{m.month.slice(0,7)}</option>)}</select></label>
      <p>الراتب {money(salary.total)} · المدفوع {money(salary.paid)} · المتبقي {money(salary.due)}</p>
      {payment("salary",salary.due,"راتب "+salary.month.slice(0,7))}</>}
    {data.investor&&<><h3>صرف للمستثمر · {data.investor.name}</h3>
      <p>المتبقي من الأرباح المعتمدة {money(data.investor.due)}</p>
      {payment("investor",data.investor.due,data.investor.name)}</>}
  </article>;
}
