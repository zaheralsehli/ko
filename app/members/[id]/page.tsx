"use client";
/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/purity */

import { CoachTransfer } from "@/app/_components/coach-transfer";
import { postMember, Manage } from "@/app/_components/member-management";
import { MembershipTerm } from "@/app/_components/membership-term";
import { ClubMessage } from "@/app/_components/club-message";
import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { AdminShell, EmptyState, ErrorState, LoadingState, money } from "@/app/_components/admin-shell";
import { phoneDigits } from "@/lib/club-whatsapp.mjs";
import { WhatsAppAction } from "@/app/_components/whatsapp-action";
import { PersonArchive, PersonAvatar } from "@/app/_components/person-archive";
import { TraineeAccountCard } from "@/app/_components/trainee-account-card";
import { clubDate, nextCalendarDate } from "@/lib/club-date";
import { toMinorUnits } from "@/lib/payment-amount";

type Detail = {
  member: Record<string, any>; subscriptions: any[]; invoices: any[]; payments: any[]; attendance: any[];
  progress: any[]; measurements: any[]; notes: any[];
  isAdmin:boolean; canManageBilling: boolean; canTrack: boolean; courses: Array<{ id: string; name: string; coach_id:string; schedule:string; monthly_price: number }>;
};
const tabs = ["نظرة عامة", "الأرشيف والبطولات", "الاشتراكات", "الحضور", "المدفوعات", "التقدم", "الملاحظات"];
const paymentMethods = ["نقدي", "تحويل بنكي", "محفظة إلكترونية"];

export default function MemberProfile() {
  return <Suspense fallback={<LoadingState />}><MemberProfileContent /></Suspense>;
}

function MemberProfileContent() {
  const params = useSearchParams();
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState(() => params.get("tab") === "subscription" ? 2 : 0);
  const [created] = useState(() => params.get("created") === "1");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState("");
  const [selectedCourse, setSelectedCourse] = useState("");
  const [selectedInvoice, setSelectedInvoice] = useState("");
  const [selectedPayment, setSelectedPayment] = useState("");
  const request = useRef<{ draft: string; key: string } | null>(null);
  const load = useCallback((signal?: AbortSignal) => fetch(`/api/members/${id}`, { signal }).then(async response => {
    setData(response.ok ? await response.json() : null);
  }).catch(() => { if (!signal?.aborted) setData(null); }).finally(() => {
    if (!signal?.aborted) setLoading(false);
  }), [id]);
  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    return () => request.abort();
  }, [load]);
  async function save(path: string, body: Record<string, unknown>, successMessage: string) {
    if (saving) return;
    const draft = JSON.stringify([path, body]);
    if (request.current?.draft !== draft) request.current = { draft, key: crypto.randomUUID() };
    setSaving(true);
    setReceipt("");
    setNotice("");
    try {
      const response = await postMember(path,body,request.current.key);
      const result = await response.json();
      if (!response.ok) {
        setNotice(result.error || "تعذر الحفظ.");
        return;
      }
      request.current = null;
      setSelectedCourse("");
      setSelectedInvoice("");
      setSelectedPayment("");
      setNotice(result.payment?.commission != null
        ? `تم تسجيل القبض. عمولة الكابتن ${money(result.payment.commission)} بنسبة ${result.payment.percentage}%.`
        : result.renewal?.waived ? "تم تفعيل الاشتراك بإعفاء كامل بدون دفعة." : successMessage);
      setReceipt(result.payment?.payment_id || result.renewal?.payment_id || "");
      await load();
    } catch {
      setNotice("تعذر الاتصال. أعد إرسال نفس البيانات للمحاولة.");
    } finally {
      setSaving(false);
    }
  }

  function renew(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const previouslyPaid=form.get("paid")==="previous";
    const paid = form.get("paid") === "yes";
    void save(`/api/members/${id}/renew`, {
      courseId: form.get("courseId"), startDate:form.get("startDate"), endDate: form.get("endDate"),
      months: Number(form.get("months")), discount: Number(form.get("discount")), percent: form.get("percent"), remember: form.has("remember"), discountReason: form.get("discountReason"),
      amount: Number(form.get("amount")), paid, previouslyPaid, method: form.get("method"),
    }, previouslyPaid?"تم حفظ الاشتراك كمدفوع سابقاً دون قبض جديد.":paid ? "تم حفظ الاشتراك والفاتورة والدفعة." : "تم حفظ الاشتراك وإصدار فاتورة بانتظار الدفع.");
  }

  function track(event: FormEvent<HTMLFormElement>, kind: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form).entries());
    void save(`/api/members/${id}/records`, { ...fields, kind }, "تم حفظ السجل.");
  }

  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => { if (notice && !saving && tab===2) feedback.current?.scrollIntoView({block:"center"}); }, [notice,saving,tab]);
  const firstForm = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (loading || tab !== 2 || !firstForm.current) return;
    const frame = requestAnimationFrame(() => {
      firstForm.current?.focus({preventScroll:true});
      firstForm.current?.scrollIntoView({block:"start"});
    });
    return () => cancelAnimationFrame(frame);
  }, [loading, tab, id]);
  if (loading) return <AdminShell title="ملف المتدرب" active="/members"><LoadingState /></AdminShell>;
  if (!data) return <AdminShell title="ملف المتدرب" active="/members"><ErrorState message="تعذر تحميل الملف أو لا تملك صلاحية الوصول إليه." /></AdminShell>;
  const m = data.member;
  const frozen = m.resume_on > clubDate();
  const current = data.subscriptions.find(s => s.status === "نشط" || s.status === "بانتظار الدفع");
  const course = data.courses.find(row => row.id === (selectedCourse || current?.course_id)) ?? data.courses[0];
  const invoice = data.invoices.find(row => row.id === selectedInvoice && row.amountDue > 0);
  const payment = data.payments.find(row => row.id === selectedPayment);

  const initial = data.canManageBilling && !frozen && !current && m.membership_status==="مبدئي";
  const subscriptionForm = data.canManageBilling && !frozen && (course ? <article className="panel">
        <h2>{current ? "اشتراك أو تجديد" : "تسجيل أول اشتراك"}</h2>
        <form className="data-form" onSubmit={renew}>
          <label>الدورة<select name="courseId" value={course.id} onChange={event => setSelectedCourse(event.target.value)}>
            {data.courses.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select></label>
          <MembershipTerm key={course.id + ":" + m.renewal_date}
            renewal={m.renewal_date ?? null} price={course.monthly_price} initial={m.discount_percent}>
          <PaymentMethod /></MembershipTerm>
          <button className="primary-button" disabled={saving}>{saving ? "جارِ الحفظ…" : "حفظ الاشتراك"}</button>
        </form>
      </article> : <EmptyState title="لا توجد دورات نشطة" detail="أضف دورة نشطة لتسجيل اشتراك." />);
  if(m.archived_at)return <AdminShell title="متدرب مؤرشف" active="/members"><article className="panel"><h2>{m.full_name}</h2><Manage id={id} action="restore"/><Link href="/members">رجوع للقائمة</Link></article></AdminShell>;
  return <AdminShell title="ملف المتدرب" subtitle="الاشتراكات والحضور والفواتير" active="/members">
    <div className="profile-hero">
      <PersonAvatar src={m.avatar_url} name={m.full_name} size={56} />
      <div><h2>{m.full_name}</h2><p>{m.member_code || "—"} · <bdi dir="ltr">{phoneDigits(m.phone) || "لا يوجد هاتف"}</bdi> · {frozen ? "مجمّد حتى " + m.resume_on : m.membership_status}</p></div>
      <div className="profile-actions">
        {initial && tab!==2 && <button type="button" className="primary-button" onClick={()=>setTab(2)}>إكمال الاشتراك</button>}
        {data.canManageBilling && !frozen && m.renewal_date && ["نشط","منتهي"].includes(m.membership_status) && <ClubMessage memberId={id} renewal={m.renewal_date} />}<Link className="secondary-button" href="/members">رجوع للقائمة</Link></div>
    </div>
    {tab===0&&data.canManageBilling&&<article className="panel"><Manage id={id} action="archive"/>{data.isAdmin&&<Manage id={id} action="delete" code={m.member_code||m.full_name}/>}</article>}
    {notice && <div ref={feedback} className="notice" role="status">{notice} {receipt && data.canManageBilling && <ClubMessage memberId={id} paymentId={receipt} />}</div>}
    {initial && tab===2 && <div className="ko-first-form" tabIndex={-1} ref={firstForm} aria-label="تسجيل أول اشتراك">
      <p>{created ? "تم حفظ ملف " : "ملف "}<strong>{m.full_name}</strong> · أكمل الاشتراك لتسجيل الدورة وموعد التجديد.</p>
      {subscriptionForm}
    </div>}
    <section className="data-grid">
      <Stat label="الدورة الحالية" value={current?.courses?.name || "لا يوجد اشتراك"} detail={current?.courses?.monthly_price ? money(current.courses.monthly_price) : ""} />
      <Stat label="موعد التجديد" value={m.renewal_date || "—"} detail={current?.courses?.schedule || m.training_schedule} />
      <Stat label="الرسوم الحالية" value={money(current?.amount ?? m.monthly_fee)} detail={frozen ? "مجمّد" : m.membership_status} />
    </section>
    <div className="profile-tabs-data">{tabs.map((label, index) => <button key={label} className={tab === index ? "active" : ""} onClick={() => setTab(index)}>{label}</button>)}</div>
    {tab === 1 && <PersonArchive type="member" id={id} />}
    {(tab === 0 || (created && tab === 2)) && <TraineeAccountCard memberId={id} name={m.full_name} />}
    {tab === 0 && <section className="split-grid">
      <div><RecordList title="بيانات المتدرب" rows={[
        { a: "الجوال", b:phoneDigits(m.phone)||"—" },
        { a: "واتساب", b: phoneDigits(m.whatsapp || m.phone) || "—" },
        { a: "الكابتن", b: m.assigned_coach?.full_name || "غير محدد" },
        { a: "الأهداف", b: m.goals || "لم تسجل" },
        { a: "تاريخ الانضمام", b: m.join_date || "—" },
      ]} />
      {data.canManageBilling&&<details className="panel" key={JSON.stringify([m.phone,m.whatsapp,m.goals,m.join_date])}>
        <summary style={{cursor:"pointer",fontWeight:700}}>تعديل بيانات المتدرب</summary>
        <form className="data-form" onSubmit={event=>{
          event.preventDefault();
          const fields=Object.fromEntries(new FormData(event.currentTarget));
          void save(`/api/members/${id}/contact`,{...fields,old:{phone:m.phone,whatsapp:m.whatsapp,goals:m.goals,join_date:m.join_date}},"تم تحديث بيانات المتدرب.");
        }}>
          <label>رقم الجوال<input type="tel" dir="ltr" name="phone" defaultValue={phoneDigits(m.phone)} maxLength={30}/></label>
          <label>واتساب إذا كان مختلفاً<input type="tel" dir="ltr" name="whatsapp" defaultValue={m.whatsapp===m.phone?"":phoneDigits(m.whatsapp)} maxLength={30} placeholder="يُستخدم رقم الجوال تلقائياً"/></label>
          <label>الأهداف<textarea name="goals" defaultValue={m.goals??""} maxLength={500}/></label>
          <label>تاريخ الانضمام<input name="join_date" type="date" defaultValue={m.join_date} required max={clubDate()}/></label>
          <small>لتغيير الكابتن استخدم النقل من الاشتراكات. تغيير رقم واتساب يستلزم موافقة جديدة للرسائل التلقائية.</small>
          <button className="primary-button" disabled={saving}>حفظ البيانات</button>
        </form>
      </details>}</div>
      <RecordList title="ملخص الحضور" rows={[
        { a: "حضور موثق", b: String(data.attendance.filter(a => a.status === "حاضر").length) },
        { a: "كل السجلات", b: String(data.attendance.length) },
      ]} />
    </section>}
    {tab === 2 && <section className="split-grid">
      {data.canManageBilling && m.assigned_coach_id && <CoachTransfer key={id + m.assigned_coach_id}
        member={id} from={m.assigned_coach_id} name={m.assigned_coach?.full_name} frozen={frozen} saving={saving}
        activeCount={data.subscriptions.filter(s=>["نشط","بانتظار الدفع"].includes(s.status)&&s.end_date>=clubDate()).length}
        onMove={body=>void save(`/api/members/${id}/transfer`,body,"تم النقل مع حفظ مستحقات الكابتن الأصلي.")} />}
      <article className="panel"><h2>الاشتراكات</h2>{data.subscriptions.map(s=><div key={s.id}>
        <b>{s.courses?.name} · {money(s.amount)} · {s.status}{data.invoices.some(i=>i.subscription_id===s.id&&i.previously_paid)?" · مدفوع سابقاً":""}</b><p>من {s.start_date} إلى {s.end_date} · {data.invoices.find(i=>i.subscription_id===s.id)?.invoice_number}</p>
        {data.canManageBilling&&!frozen&&["نشط","بانتظار الدفع"].includes(s.status)&&<Manage action="dates" id={id} sub={s}/>}</div>)}</article>
      {data.canManageBilling && (frozen || (current?.status === "نشط" && current.end_date >= clubDate())) &&
        <article className="panel"><h2>{frozen ? "الاشتراك مجمّد" : "تجميد الاشتراك"}</h2>
          {frozen ? <>
            <p>العودة تلقائياً يوم {m.resume_on}. موعد التجديد بعد التمديد {m.renewal_date}.</p>
            <button type="button" className="secondary-button" disabled={saving} onClick={() => {
              if (confirm("استئناف الاشتراك اليوم واحتساب أيام التجميد الفعلية فقط؟"))
                void save(`/api/members/${id}/freeze`,{action:"resume"},"تم استئناف الاشتراك وتحديث موعد التجديد.");
            }}>استئناف اليوم</button>
          </> : <form className="data-form" onSubmit={event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void save(`/api/members/${id}/freeze`,{action:"freeze",resumeOn:form.get("resumeOn"),reason:form.get("reason")},"تم التجميد وتمديد الاشتراك.");
          }}>
            <p>يتوقف الحضور والتجديد من اليوم لكل اشتراكات المتدرب النشطة وتُضاف أيام التوقف إلى المدة.</p>
            <label>أول يوم عودة<input name="resumeOn" type="date" min={nextCalendarDate(clubDate())} required /></label>
            <label>سبب التجميد<input name="reason" maxLength={300} required /></label>
            <button className="secondary-button" disabled={saving}>تأكيد التجميد</button>
          </form>}
        </article>}
      {data.canManageBilling && !frozen && data.subscriptions.filter(s=>["نشط","بانتظار الدفع"].includes(s.status)&&s.end_date>=clubDate()).map(s=>{
        const choices=data.courses.filter(c=>c.coach_id===m.assigned_coach_id&&c.id!==s.course_id);
        return <article className="panel" key={s.id}><h2>تغيير التوقيت بدون دفعة</h2>
          <p>{s.courses?.name} · حتى {s.end_date}</p>
          {choices.length?<form className="data-form" onSubmit={e=>{
            e.preventDefault();
            const courseId=new FormData(e.currentTarget).get("courseId");
            void save(`/api/members/${id}/move-time`,{subscriptionId:s.id,oldCourse:s.course_id,courseId},"تم تغيير الموعد مع الحفاظ على الدفعات وتاريخ الانتهاء.");
          }}>
            <label>الموعد الجديد<select required name="courseId" defaultValue=""><option value="">اختر موعداً لنفس الكابتن</option>
              {choices.map(c=><option key={c.id} value={c.id}>{c.name} · {c.schedule}</option>)}</select></label>
            <button className="primary-button" disabled={saving}>حفظ التوقيت فقط</button>
          </form>:<p>لا يوجد موعد بديل لدى هذا الكابتن.</p>}
        </article>;
      })}
      {!initial && subscriptionForm}
    </section>}
    {tab === 3 && <RecordList title="سجل الحضور" rows={data.attendance.map(a => ({ a: a.courses?.name || "حصة", b: `${new Date(a.attended_at).toLocaleDateString("ar-SY-u-nu-latn")} · ${a.status}` }))} />}
    {tab === 4 && <section className="split-grid">
      <article className="panel"><h2>الفواتير</h2>
        {data.invoices.length ? <div className="data-list">{data.invoices.map(row => <div key={row.id}>
          <b>{row.invoice_number}</b>
          {row.billing_owner && <span>صاحب الفاتورة · {row.billing_owner.full_name}</span>}
          {Number(row.discount_amount) > 0 && <span>قبل الخصم {money((toMinorUnits(row.total) + toMinorUnits(row.discount_amount)) / 100)} · خصم {money(row.discount_amount)} · {row.discount_reason}</span>}
          <span>{row.title} · {money(row.total)} · {row.previously_paid?"مدفوع سابقاً · دون قبض جديد":Number(row.total) === 0 && row.status==="paid" ? "إعفاء كامل" : row.status === "paid" ? "مدفوعة" : row.status === "void" ? "ملغاة" : `متبقي ${money(row.amountDue)}`}</span>
          {data.canManageBilling && row.previously_paid && row.status==="paid" && row.subscription_id &&
            row.billing_coach_id && Number(row.total)>0 && !data.payments.some(p=>p.invoice_id===row.id) &&
            <details className="wide">
              <summary style={{cursor:"pointer",fontWeight:700}}>تحويل إلى مدفوع الآن</summary>
              <form className="data-form" onSubmit={event=>{
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                const method = form.get("method");
                if (!window.confirm(`تسجيل قبض اليوم بقيمة ${money(row.total)} بطريقة ${method} للفاتورة ${row.invoice_number}؟`)) return;
                void save(`/api/members/${id}/invoices/${row.id}/payments`,{
                  action:"collect_previous", confirmed:form.get("confirmed")==="yes", method, amount:Number(row.total)
                },"تم تسجيل القبض.");
              }}>
                <p className="wide">سيُسجّل كامل مبلغ الفاتورة اليوم وتُحتسب عمولة {row.billing_owner?.full_name || "صاحب الفاتورة"} وفق النسبة المعتمدة، مع حفظ تواريخ الاشتراك.</p>
                <PaymentMethod />
                <label className="wide" style={{display:"flex",alignItems:"center",gap:8}}>
                  <input type="checkbox" name="confirmed" value="yes" required style={{width:20,flexShrink:0}} />
                  تأكدت أن المبلغ لم يُحتسب في الرصيد الافتتاحي أو بسند آخر، وأن العمولة لم تُسوَّ سابقاً.
                </label>
                <button type="submit" className="primary-button wide" disabled={saving}>{saving?"جارٍ التسجيل…":"تسجيل قبض "+money(row.total)}</button>
              </form>
            </details>}
          {data.canManageBilling&&row.status==="issued"&&row.subscription_id&&!data.payments.some(p=>p.invoice_id===row.id)&&<Manage action="void" id={id} invoice={row.id}/>}
          {data.canManageBilling && row.amountDue > 0 && <div className="member-row-actions">
            <button className="secondary-button" onClick={() => { setSelectedPayment(""); setSelectedInvoice(row.id); }}>تسجيل دفعة</button>
            <WhatsAppAction phone={m.whatsapp || m.phone} name={m.full_name} label="تذكير واتساب"
              message={`مرحباً ${m.full_name}، معك فريق KO Fighters. متبقي ${money(row.amountDue)} على الفاتورة ${row.invoice_number}.`} />
          </div>}
        </div>)}</div> : <EmptyState title="لا توجد فواتير" detail="ستظهر الفواتير عند إصدارها." />}
      </article>
      {invoice && <article className="panel"><h2>دفعة على {invoice.invoice_number}</h2>
        <form key={invoice.id} className="data-form" onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void save(`/api/members/${id}/invoices/${invoice.id}/payments`, {
            amount: Number(form.get("amount")), method: form.get("method"),
          }, "تم تسجيل الدفعة وتحديث رصيد الفاتورة.");
        }}>
          <label>المبلغ<input name="amount" type="number" min="0.01" max={invoice.amountDue} step="0.01" defaultValue={invoice.amountDue} required /></label>
          <PaymentMethod /><button className="primary-button" disabled={saving}>{saving ? "جارِ التسجيل…" : "تسجيل الدفعة"}</button>
        </form>
      </article>}
      <article className="panel"><h2>الدفعات المسجلة</h2>
        {data.payments.length ? <div className="data-list">{data.payments.map(row => <div key={row.id}>
          <b>{money(row.amount)} · {row.method}</b>
          <span>{row.invoice_number} · {clubDate(new Date(row.paid_at))}</span>
          {data.canManageBilling && !Number(row.refunded_amount) && <ClubMessage memberId={id} paymentId={row.id} />}
          {!!Number(row.refunded_amount) && <span>مسترد {money(row.refunded_amount)}</span>}
          {data.canManageBilling && toMinorUnits(row.amount) > toMinorUnits(row.refunded_amount ?? 0) && <button className="secondary-button"
            onClick={() => { setSelectedInvoice(""); setSelectedPayment(row.id); }}>استرداد</button>}
        </div>)}</div> : <EmptyState title="لا توجد دفعات" detail="ستظهر الدفعات عند تسجيلها." />}
      </article>
      {payment && <article className="panel"><h2>استرداد دفعة</h2>
        <form key={payment.id} className="data-form" onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void save(`/api/members/${id}/payments/${payment.id}/refund`, { amount: Number(form.get("amount")), reason: form.get("reason") },
            "تم تسجيل سند الاسترداد وتحديث العمولة.");
        }}>
          <label>المبلغ<input name="amount" type="number" min="0.01" step="0.01" max={(toMinorUnits(payment.amount) - toMinorUnits(payment.refunded_amount ?? 0)) / 100} required /></label>
          <label>السبب<input name="reason" maxLength={500} required /></label>
          <button className="primary-button" disabled={saving}>{saving ? "جارِ التسجيل…" : "تسجيل الاسترداد"}</button>
        </form>
      </article>}
    </section>}
    {tab === 5 && <section className="split-grid">
      <RecordList title="التقدم" rows={data.progress.map(p => ({ a: `${p.weight || "—"} كغ`, b: p.notes || p.logged_at }))} />
      <RecordList title="القياسات" rows={data.measurements.map(x => ({ a: `خصر ${x.waist_cm || "—"} سم`, b: `دهون ${x.body_fat_percent || "—"}%` }))} />
      {data.canTrack && <>
        <article className="panel"><h2>تسجيل تقدم</h2><form className="data-form" onSubmit={event => track(event, "progress")}>
          <label>الوزن بالكيلو<input type="number" name="weight" min="0.01" step="0.01" /></label>
          <label>الملاحظة<input name="notes" maxLength={1000} /></label>
          <button className="primary-button" disabled={saving}>حفظ التقدم</button>
        </form></article>
        <article className="panel"><h2>تسجيل قياسات</h2><form className="data-form" onSubmit={event => track(event, "measurements")}>
          <label>الخصر بالسم<input type="number" name="waist" min="0.01" step="0.01" /></label>
          <label>الورك بالسم<input type="number" name="hip" min="0.01" step="0.01" /></label>
          <label>نسبة الدهون<input type="number" name="fat" min="0" max="100" step="0.01" /></label>
          <button className="primary-button" disabled={saving}>حفظ القياسات</button>
        </form></article>
      </>}
    </section>}
    {tab === 6 && <section className="split-grid">
      <RecordList title="ملاحظات الكوتش" rows={data.notes.map(n => ({ a: n.staff?.full_name || "الإدارة", b: n.note }))} />
      {data.canTrack && <article className="panel"><h2>إضافة ملاحظة</h2><form className="data-form" onSubmit={event => track(event, "note")}>
        <label>الملاحظة<textarea name="note" maxLength={2000} required /></label>
        <button className="primary-button" disabled={saving}>حفظ الملاحظة</button>
      </form></article>}
    </section>}
  </AdminShell>;
}

function PaymentMethod() {
  return <label>طريقة الدفع<select name="method">{paymentMethods.map(method => <option key={method}>{method}</option>)}</select></label>;
}
function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <article className="panel"><h3>{label}</h3><strong>{value}</strong><p>{detail}</p></article>;
}
function RecordList({ title, rows }: { title: string; rows: Array<{ a: string; b: string }> }) {
  return <article className="panel"><h2>{title}</h2>{rows.length ? <div className="data-list">{rows.map((row, index) =>
    <div key={`${row.a}-${index}`}><b>{row.a}</b><span>{row.b}</span></div>
  )}</div> : <EmptyState title="لا توجد سجلات" detail="ستظهر البيانات هنا عند إضافتها." />}</article>;
}
