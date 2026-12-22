"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { money } from "@/app/_components/admin-shell";
import { clubDate } from "@/lib/club-date";

type Trainee = { id: string; name: string; code: string | null; phone: string | null; state: "active" | "ending" | "expired" | "none"; daysLeft: number | null; course: string | null; end: string | null; fee: number | null };
type Payment = { id: string; number: string; at: string; amount: number; direction: string; title: string; trainee: string | null; traineeId: string | null; course: string | null; method: string | null; receivedIn: string | null; receivedBy: string | null };
type Statement = {
  partner?:{percentage:number;estimate:number|null;balance:number;total:number;draws:Array<{amount:number;at:string}>}|null;
  coach: { full_name: string; supervises: boolean; compensation_type: string };
  period: { from: string; to: string }; percentage: number | null;
  trainees: Trainee[]; counts: Record<Trainee["state"], number>;
  money: { collected: number; refunded: number; net: number; earned: number; due: number; paidOut: number };
  payments: Payment[]; payouts: Array<{ amount: number; paid_at: string; method: string; note: string | null }>;
  salaries: Array<{ month: string; amount: number; paidAt: string | null }>;
};

const stateLabels: Record<Trainee["state"], string> = { active: "دافع ومسجّل", ending: "قرب يخلص", expired: "ما جدّد", none: "غير مسجّل" };
const methods: Record<string, string> = { cash: "نقدي", bank: "تحويل بنكي", wallet: "محفظة", card: "بطاقة" };

/** "My account" for a coach: who paid, who didn't, every payment with where it was received, and what the coach earned. */
export function CoachStatement({ staffId }: { staffId: string }) {
  const [from, setFrom] = useState(() => `${clubDate().slice(0, 7)}-01`);
  const [to, setTo] = useState(() => clubDate());
  const [data, setData] = useState<Statement | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Trainee["state"] | "all">("all");
  const [tab, setTab] = useState<"trainees" | "money">("trainees");
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/coaches/${staffId}/statement?from=${from}&to=${to}`, { signal: controller.signal, cache: "no-store" })
      .then(async response => { const body = await response.json(); if (!response.ok) throw new Error(body.error); setData(body); setError(""); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error && reason.message ? reason.message : "تعذر تحميل الحساب."); });
    return () => controller.abort();
  }, [staffId, from, to]);
  if (!data) return <section className="panel coach-statement">{error || "جارٍ تحميل الحساب…"}</section>;
  const share=data.partner;
  const balance=share?Math.round((share.balance+(share.estimate??0))*100)/100:0;
  const list = filter === "all" ? data.trainees : data.trainees.filter(t => t.state === filter);
  return <section className="coach-statement">
    <div className="statement-kpis">
      <article><small>المتدربين الدافعين</small><b>{data.counts.active + data.counts.ending}</b><span>من {data.trainees.length}</span></article>
      <article><small>صافي قبض النادي من متدربيك</small><b>{money(data.money.net)}</b><span>{data.payments.filter(p => p.direction === "income").length} دفعة</span></article>
      {share&&<>
        <article><small>حصتك من صافي ربح النادي ({share.percentage}٪)</small><b>{share.estimate===null?"راجع الرصيد المعتمد":money(share.estimate)}</b><span>{share.estimate===null?"تتضمن الفترة توزيعاً معتمداً":"تقدير الفترة بعد المصاريف"}</span></article>
        <article><small>سحوبات الفترة</small><b>{money(share.total)}</b><span>شاملة السلف</span></article>
        <article><small>{balance<0?"سلفة متبقية عليك":"المتبقي لك"} {share.estimate!==null?"تقديرياً":""}</small><b>{money(Math.abs(balance))}</b><span>الرصيد المعتمد بعد السحوبات {money(share.balance)}</span></article>
      </>}
      {!share && data.percentage !== null && data.percentage > 0 && <article><small>حصتك ({data.percentage}%)</small><b>{money(data.money.earned)}</b><span>المستحق غير المدفوع {money(data.money.due)}</span></article>}
      {!share&&data.percentage!==null&&data.percentage>0&&<article><small>إجمالي السحوبات خلال الفترة</small><b>{money(data.money.paidOut)}</b><span>المتبقي من كل الفترات {money(data.money.due)}</span></article>}
      {data.salaries.length > 0 && <article><small>آخر راتب</small><b>{money(data.salaries[0].amount)}</b><span>شهر {data.salaries[0].month?.slice(0, 7)}</span></article>}
    </div>
    <nav className="person-tabs">
      <button className={tab === "trainees" ? "active" : ""} onClick={() => setTab("trainees")}>متدربيني</button>
      <button className={tab === "money" ? "active" : ""} onClick={() => setTab("money")}>المصاري ومن وين إجت</button>
    </nav>
    {tab === "trainees" && <article className="panel">
      <div className="statement-filters">{(["all", "active", "ending", "expired", "none"] as const).map(key =>
        <button key={key} className={`chip state-${key} ${filter === key ? "active" : ""}`} onClick={() => setFilter(key)}>
          {key === "all" ? `الكل ${data.trainees.length}` : `${stateLabels[key]} ${data.counts[key]}`}</button>)}</div>
      {list.length ? <ul className="statement-list">{list.map(t => <li key={t.id} className={`state-${t.state}`}>
        <Link href={`/members/${t.id}`}><b>{t.name}</b><small>{t.course ?? "بدون دورة"}{t.end ? ` · ${t.state === "expired" ? "انتهى" : "ينتهي"} ${t.end}` : ""}</small></Link>
        <span className="state-pill">{stateLabels[t.state]}{t.state === "ending" && t.daysLeft !== null ? ` (${t.daysLeft} يوم)` : ""}</span>
      </li>)}</ul> : <p className="muted">ما في متدربين بهالحالة.</p>}
    </article>}
    {tab === "money" && <article className="panel">
      <div className="finance-filters inline-form">
        <label>من<input type="date" value={from} onChange={e => e.target.value && setFrom(e.target.value)} /></label>
        <label>إلى<input type="date" value={to} onChange={e => e.target.value && setTo(e.target.value)} /></label>
      </div>
      {share&&<><h3>سحوبات الشريك خلال الفترة</h3>{share.draws.map((d,i)=><p key={i}>{clubDate(new Date(d.at))} · {money(d.amount)}</p>)}<h3>دفعات المتدربين للنادي</h3></>}
      {data.payments.length ? <ul className="statement-list money">{data.payments.map(p => <li key={p.id}>
        <span><b>{p.trainee ?? p.title}</b>
          <small>{p.course ? `${p.course} · ` : ""}{new Date(p.at).toLocaleDateString("ar-SY-u-nu-latn", { timeZone: "Asia/Damascus" })}
            {p.receivedIn ? ` · استُلمت في ${p.receivedIn}` : ""}{p.method ? ` (${methods[p.method] ?? p.method})` : ""}{p.receivedBy ? ` · سجّلها ${p.receivedBy}` : ""}</small></span>
        <em className={p.direction === "expense" ? "out" : "in"}>{p.direction === "expense" ? "−" : "+"}{money(p.amount)}</em>
      </li>)}</ul> : <p className="muted">ما في دفعات بهالفترة.</p>}
      {data.payouts.length > 0 && <><h3>اللي استلمته من النادي</h3><ul className="statement-list">{data.payouts.map((p, i) => <li key={p.paid_at + i}>
        <span><b>{money(p.amount)}</b><small>{new Date(p.paid_at).toLocaleDateString("ar-SY-u-nu-latn", { timeZone: "Asia/Damascus" })} · {p.method}{p.note ? ` · ${p.note}` : ""}</small></span></li>)}</ul></>}
      {data.salaries.length > 0 && <><h3>الرواتب</h3><ul className="statement-list">{data.salaries.map(s => <li key={s.month}>
        <span><b>راتب {s.month?.slice(0, 7)}</b><small>{s.paidAt ? new Date(s.paidAt).toLocaleDateString("ar-SY-u-nu-latn", { timeZone: "Asia/Damascus" }) : ""}</small></span><em className="in">{money(s.amount)}</em></li>)}</ul></>}
    </article>}
  </section>;
}
