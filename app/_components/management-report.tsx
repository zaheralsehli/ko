"use client";
import { ExcelButton } from "./excel-button";
import { useEffect, useState } from "react";
import { MonthClosing } from "./month-closing";
import Link from "next/link";
import { clubDate } from "@/lib/club-date";
import { periodForMonth, type incomeReport, type memberCounts } from "@/lib/management-report";

type Data = {
  kpis: Record<string,number>;
  comparison: {unit:"men"|"women"|"office";gross:number;returned:number;out:number;remaining:number}[];
  report: ReturnType<typeof incomeReport> & {
    today:string; counts:ReturnType<typeof memberCounts>; commissionEarned:number; distributable:number;
    partners: {partner_id:string;name:string;percentage:number;entitlement:number}[];
  };
};
const num = new Intl.NumberFormat("ar-SY-u-nu-latn",{maximumFractionDigits:2});
const fmt = (n:number) => num.format(Math.round(n*100)/100 || 0);
const names = {men:"الشباب",women:"النساء",office:"الإدارة"};

export function ManagementReport() {
  const today=clubDate();
  const [month,choose]=useState(today.slice(0,7));
  const [reload,refresh]=useState(0);
  const [result,setResult]=useState<Data|null>(null);
  const [error,setError]=useState(false);
  const {from,to}=periodForMonth(month,today);
  useEffect(()=>{
    const controller=new AbortController();
    fetch(`/api/finance/overview?dashboard=1&from=${from}&to=${to}`,{signal:controller.signal,cache:"no-store"})
      .then(async r=>{if(!r.ok) throw new Error();return r.json();})
      .then(data=>{if(!controller.signal.aborted)setResult(data);})
      .catch(()=>{if(!controller.signal.aborted)setError(true);});
    return ()=>controller.abort();
  },[from,to,reload]);
  function reset(){setResult(null);setError(false);refresh(v=>v+1);}
  return <section className="ko-mgmt" aria-label="ملخص أداء النادي">
    <div className="mg-toolbar">
      <label>شهر التقرير <input type="month" value={month} min="2000-01" max={today.slice(0,7)}
        onChange={e=>{const v=e.target.value;if(v>= "2000-01" && v<=today.slice(0,7) && /^\d{4}-(0[1-9]|1[012])$/.test(v) && v!==month){choose(v);reset();}}}/></label>
      <span>حتى <bdi>{to}</bdi> بتوقيت دمشق</span>
      <button className="secondary-button" onClick={reset}>تحديث</button>
      <ExcelButton url={`/api/finance/overview?dashboard=1&from=${from}&to=${to}`} disabled={!result} />
    </div>
    {error ? <p role="alert">تعذّر تحميل التقرير. اضغط تحديث لإعادة المحاولة.</p>
      : result ? <><MonthClosing key={month} month={month} onSaved={reset}/><Summary data={result}/></> : <p role="status">جارٍ تحميل أرقام النادي…</p>}
  </section>;
}

function Summary({data}:{data:Data}){
  const {kpis:k,report:r}=data;
  const max=Math.max(0,...r.buckets.map(b=>b.gross));
  const c=r.counts;
  return <>
    <div className="mg-cards">
      <article className="mg-result"><small>{k.netProfit<0?"صافي الخسارة":"صافي الربح"}</small>
        <strong>{fmt(Math.abs(k.netProfit))}</strong><span>المتاح للتوزيع {fmt(r.distributable)}</span></article>
      <article><small>إيرادات الفترة</small><strong>{fmt(k.monthlyGross)}</strong><span>قبل الاستردادات</span></article>
      <article><small>إجمالي التكاليف والاستردادات</small><strong>{fmt(k.totalExpenses)}</strong><span>منها رواتب مستحقة {fmt(k.salaryExpense)}</span></article>
      <article><small>باقي فواتير الفترة</small><strong>{fmt(k.outstandingInvoices)}</strong><span>فواتير متأخرة {fmt(k.overdueInvoices)}</span></article>
    </div>
    <div className="mg-columns">
      <article><h2>الإيرادات خلال الشهر</h2>
        <div className="mg-chart" aria-label="إيراد كل مجموعة أيام من الشهر">
          {r.buckets.map(b=><div key={b.start}><b>{fmt(b.gross)}</b>
            <div className="mg-bar"><i style={{height:(max?100*b.gross/max:0)+"%"}}/></div>
            <small><bdi>{b.start===b.end?fmt(b.start):fmt(b.start)+" – "+fmt(b.end)}</bdi></small>
          </div>)}
        </div><p>{max?"الأيام من بداية الشهر حتى نهاية الفترة.":"لا توجد إيرادات مسجّلة خلال الفترة."}</p>
      </article>
      <article><h2>حصص الشركاء المتوقعة</h2>
        {r.partners.map(p=><div className="mg-row" key={p.partner_id}>
          <div>{p.name} <bdi>{fmt(p.percentage)}٪</bdi><div className="mg-track"><i style={{width:p.percentage+"%"}}/></div></div>
          <b>{fmt(p.entitlement)}</b>
        </div>)}
        <p>معاينة حسب نسب الفترة. اعتماد التوزيع يتم من <Link href="/dashboard/finance/partners">حسابات الشركاء</Link>.</p>
      </article>
    </div>
    <article><h2>تفصيل التكاليف والاستردادات</h2>
      <div className="mg-strip">{[["الرواتب",k.salaryExpense],["مصاريف أخرى",k.operatingExpenses-k.salaryExpense],["عمولات مستحقة للفترة",r.commissionEarned],["استردادات",k.refunds]].map(([label,n])=><div key={label}>{label}<b>{fmt(Number(n))}</b></div>)}</div>
      <p>تدخل الرواتب المستحقة والعمولات في حساب الربح حتى قبل دفعها. رصيد الصندوق الحالي {fmt(k.cashbox)} ل.س جديدة.</p>
    </article>
    <article><h2>حركة الأقسام خلال الشهر</h2>
      <div className="mg-scroll"><table><thead><tr>{["القسم","الإيراد","المسترد","المدفوع","صافي الحركة"].map(t=><th key={t}>{t}</th>)}</tr></thead>
        <tbody>{data.comparison.map(d=><tr key={d.unit}><th>{names[d.unit]}</th>
          {[d.gross,d.returned,d.out,d.remaining].map((v,i)=><td key={i}><bdi>{fmt(v)}</bdi></td>)}</tr>)}</tbody>
      </table></div><p>تشمل المدفوعات الرواتب والعمولات المصروفة فعلياً خلال الفترة.</p>
    </article>
    <article><h2>إيرادات الكباتن وعمولاتهم</h2>
      <div className="mg-scroll"><table><thead><tr>{["الكابتن","إيراد مسجّل باسمه","العمولة","المدفوع منها","الباقي"].map(t=><th key={t}>{t}</th>)}</tr></thead>
        <tbody>{r.coaches.map(d=><tr key={d.id}><th>{d.name}</th>
          {[d.gross,d.earned,d.paid,d.due].map((v,i)=><td key={i}>{fmt(v)}</td>)}</tr>)}</tbody>
      </table></div><p>الإيرادات غير المرتبطة بكابتن تدخل في إجمالي النادي فقط.</p>
    </article>
    <article><h2>حالة المتدربين اليوم · <bdi>{r.today}</bdi></h2>
      <div className="mg-strip">{[["نشط",c.active],["ينتهي اليوم أو خلال 7 أيام",c.expiring],["مجمّد",c.frozen],["انتهت مدته",c.expired]].map(([label,n])=><div key={label}>{label}<b>{fmt(Number(n))}</b></div>)}</div>
    </article>
  </>;
}
