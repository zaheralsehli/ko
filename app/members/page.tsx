"use client";

import { ClubMessage } from "@/app/_components/club-message";
import Link from "next/link";
import { FormEvent, useEffect, useRef, useState } from "react";
import { AdminShell, EmptyState, ErrorState, LoadingState, money, StatusBadge } from "@/app/_components/admin-shell";
import { BulkAccounts } from "@/app/_components/bulk-accounts";
import { phoneDigits } from "@/lib/club-whatsapp.mjs";
import { WhatsAppAction } from "@/app/_components/whatsapp-action";
import { postMember } from "@/app/_components/member-management";
import { MembershipTerm } from "@/app/_components/membership-term";

type Member = {
  id: string; discount_percent?:number; member_code: string | null; full_name: string; phone: string | null; whatsapp: string | null; membership_status: string; renewal_date: string | null; monthly_fee: number; staff: { full_name: string } | null;
  subscription: { courses: { id: string; name: string; monthly_price: number } | null; end_date: string; amount: number } | null;
};

export default function MembersPage() {
  const [rows, setRows] = useState<Member[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [quickRenewal, setQuickRenewal] = useState<Member | null>(null);
  const [renewing, setRenewing] = useState(false);
  const [notice, setNotice] = useState("");
  const [receipt,setReceipt] = useState<{memberId:string;paymentId:string}|null>(null);
  const [soon,setSoon]=useState(false);
  const [canManage, setCanManage] = useState(false);
  const [coaches, setCoaches] = useState<Array<{id:string; full_name:string}>>([]);
  const [supervisor, setSupervisor] = useState(false);
  const [duplicate, setDuplicate] = useState<{ id: string; full_name: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const retry = useRef<{ draft: string; key: string } | null>(null);

  const load = (signal?:AbortSignal) => fetch(`/api/members?renewals=${soon?"soon":"all"}&q=${encodeURIComponent(query)}&status=${encodeURIComponent(soon?"":status)}`,{signal})
    .then(async response => ({ ok: response.ok, data: await response.json() }))
    .then(({ ok, data }) => { if(signal?.aborted)return; if (!ok) throw new Error(); setCoaches(data.coaches ?? []); setSupervisor(data.supervisor); setRows(data.members); setCanManage(data.canManage); setState("ready"); });

  useEffect(() => { const c=new AbortController(); load(c.signal).catch(() => !c.signal.aborted && setState("error")); return () => c.abort(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, status, soon]);

  async function renewQuick(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!quickRenewal?.subscription?.courses) return;
    setReceipt(null); setRenewing(true); setNotice("");
    const form = new FormData(event.currentTarget);
    const body = { courseId: quickRenewal.subscription.courses.id, startDate:form.get("startDate"), endDate: form.get("endDate"), months: Number(form.get("months")), discount: Number(form.get("discount")), percent: form.get("percent"), remember: form.has("remember"), discountReason: form.get("discountReason"),
      amount: Number(form.get("amount")), paid: form.get("paid") === "yes", previouslyPaid:form.get("paid")==="previous", method: form.get("method") };
    const draft = JSON.stringify([quickRenewal.id, body]);
    if (retry.current?.draft !== draft) retry.current = { draft, key: crypto.randomUUID() };
    try {
      const response = await postMember(`/api/members/${quickRenewal.id}/renew`,body,retry.current.key);
      const data = await response.json();
      if (!response.ok) { setNotice(data.error || "تعذر إتمام التجديد."); return; }
      retry.current = null;
      setReceipt(null);
      if (body.paid && data.renewal?.payment_id) setReceipt({memberId:quickRenewal.id,paymentId:data.renewal.payment_id});
      setQuickRenewal(null); setNotice(body.previouslyPaid?"تم التجديد كمدفوع سابقاً دون قبض جديد.":`تم تجديد اشتراك ${quickRenewal.full_name}.`); load().catch(() => setState("error"));
    } catch { setNotice("تعذر الاتصال. أعد المحاولة بنفس البيانات."); }
    finally { setRenewing(false); }
  }

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (renewing) return;
    setNotice("");
    setRenewing(true);
    try {
      const response = await fetch("/api/members", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...Object.fromEntries(new FormData(event.currentTarget)), duplicateId: duplicate?.id }) });
      const result = await response.json();
      if (response.status === 409 && result.duplicate) { setDuplicate(result.duplicate); return; }
      if (!response.ok) { setNotice(result.error || "تعذر إضافة المتدرب."); return; }
      if (result.account) {
        try { sessionStorage.setItem(`ko-new-account-${result.member.id}`, JSON.stringify(result.account)); }
        catch { /* The profile also supports issuing a replacement PIN. */ }
      }
      setAdding(false);
      window.location.assign(`/members/${result.member.id}?tab=subscription&created=1`);
    } catch { setNotice("تعذر الاتصال بالخادم."); }
    finally { setRenewing(false); }
  }

  const content = state === "loading" ? <LoadingState /> : state === "error" ? <ErrorState message="تعذر تحميل المتدربين. تحقق من صلاحية الإدارة واتصال Supabase." /> : rows.length === 0 ? <EmptyState title="لا يوجد متدربون" detail="أضف أول متدرب أو غيّر الفلاتر." /> : <article className="panel table-card"><div className="data-table"><table><thead><tr><th>المتدرب</th><th>الهاتف</th><th>واتساب سريع</th><th>الدورة الحالية</th><th>الكابتن</th><th>التجديد</th><th>إجمالي الاشتراك</th><th>الحالة</th><th>إجراء</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><td><b>{row.full_name}</b><small>{row.member_code || "—"}</small>
    {canManage && row.membership_status==="مبدئي" && !row.subscription &&
      <Link className="primary-button ko-complete-member" href={`/members/${row.id}?tab=subscription`}>إكمال الاشتراك</Link>}
    </td><td><bdi dir="ltr">{phoneDigits(row.phone) || "—"}</bdi></td><td><WhatsAppAction phone={row.whatsapp || row.phone} name={row.full_name} /></td><td>{row.subscription?.courses ? <><b>{row.subscription.courses.name}</b><small>{money(row.subscription.amount)}</small></> : "لا يوجد اشتراك"}</td><td>{row.staff?.full_name || "غير مخصص"}</td><td>{row.renewal_date || "—"}</td><td>{money(row.subscription?.amount ?? row.monthly_fee)}</td><td><StatusBadge>{row.membership_status}</StatusBadge></td><td><div className="member-row-actions">{canManage && row.membership_status !== "مؤرشف" && row.membership_status !== "مجمّد" && row.subscription?.courses && <button className="secondary-button" onClick={() => { setNotice(""); setQuickRenewal(row); }}>تجديد سريع</button>}<Link href={`/members/${row.id}`}>التفاصيل ←</Link></div></td></tr>)}</tbody></table></div></article>;

  return <AdminShell title="إدارة المتدربين" subtitle="الاشتراكات والأرصدة والحضور" active="/members" action={canManage && <button className="primary-button" onClick={() => {setReceipt(null); setDuplicate(null); setNotice(""); setAdding(value => !value);}}>{adding ? "إلغاء الإضافة" : "إضافة متدرب"}</button>}>
    {notice && <p className="notice">{notice} {receipt && canManage && <ClubMessage {...receipt} />}</p>}
    {canManage && !supervisor && <BulkAccounts />}
    {canManage&&<section className="panel">
      <button className={soon?"primary-button":"secondary-button"} aria-pressed={soon} onClick={()=>{setStatus("");setQuery("");setRows([]);setSoon(v=>!v)}}>{soon?"عرض جميع المتدربين":"تذكير التجديد · اليوم والثلاثة أيام القادمة"}</button>
      {soon&&<><p>راجع الرقم ونص التذكير، ثم أكّد الإرسال في واتساب.</p>
        {state==="ready"&&rows.map(row=><div key={row.id} className="finance-account"><span>{row.full_name}<small>{row.renewal_date}</small></span>
         {row.renewal_date && <ClubMessage memberId={row.id} renewal={row.renewal_date} />}
        </div>)}</>}
    </section>}
    {adding && <article className="panel"><h2>متدرب جديد</h2><form className="data-form" onSubmit={addMember}>
      <label>الاسم<input name="full_name" onChange={() => setDuplicate(null)} maxLength={180} autoComplete="off" required /></label>
      {supervisor && <label>الكوتش المسؤول<select name="assigned_coach_id" required defaultValue="">
        <option value="">اختر من كباتن القسم</option>
        {coaches.map(coach => <option key={coach.id} value={coach.id}>{coach.full_name}</option>)}
      </select></label>}
      <label>الهاتف<input name="phone" onChange={() => setDuplicate(null)} type="tel" maxLength={30} /></label>
      <label>واتساب إن كان مختلفاً<input name="whatsapp" type="tel" maxLength={30} placeholder="نفس رقم الهاتف" /></label>
      <label>الأهداف<input name="goals" maxLength={500} /></label>
      {duplicate && <div role="alert" className="term-summary">يوجد ملف بنفس الاسم أو الهاتف. <Link className="detail-link" href={`/members/${duplicate.id}`}>فتح ملف {duplicate.full_name}</Link>
        <label className="check-field"><input type="checkbox" required />تأكدت أنه شخص آخر</label></div>}
      <button className="primary-button" disabled={renewing}>{renewing ? "جارٍ الإضافة…" : duplicate ? "إنشاء ملف منفصل" : "فتح الملف وتسجيل الاشتراك"}</button>
    </form></article>}
    <div className="data-toolbar"><input aria-label="بحث في المتدربين" value={query} onChange={event => setQuery(event.target.value)} placeholder="ابحث بالاسم أو الرقم أو الهاتف" /><select disabled={soon} aria-label="فلترة الحالة" value={status} onChange={event => setStatus(event.target.value)}><option value="">كل الحالات</option><option>نشط</option><option>مبدئي</option><option>بانتظار الدفع</option><option>موقوف</option><option>مجمّد</option>{canManage&&<option>مؤرشف</option>}</select></div>
    {content}
    {quickRenewal && <div className="modal-backdrop"><section className="modal renewal-modal" role="dialog" aria-modal="true" aria-labelledby="quick-renewal-title"><button className="modal-close" disabled={renewing} aria-label="إغلاق" onClick={() => setQuickRenewal(null)}>×</button><form onSubmit={renewQuick}><p className="eyebrow">تجديد سريع</p><h2 id="quick-renewal-title">{quickRenewal.full_name}</h2><p>{quickRenewal.subscription?.courses?.name} · {quickRenewal.renewal_date || "اشتراك جديد"}</p>{notice && <p role="alert">{notice}</p>}
      <MembershipTerm renewal={quickRenewal.renewal_date} price={quickRenewal.subscription?.courses?.monthly_price ?? 0} initial={quickRenewal.discount_percent}>
      <label>طريقة الدفع<select name="method"><option>نقدي</option><option>تحويل بنكي</option><option>محفظة إلكترونية</option></select></label></MembershipTerm><button className="primary-button wide" disabled={renewing}>{renewing ? "جارِ التجديد…" : "تأكيد التجديد"}</button></form></section></div>}
  </AdminShell>;
}
