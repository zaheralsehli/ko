"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { AdminShell, ErrorState, LoadingState, StatusBadge, money } from "@/app/_components/admin-shell";
import { clubDate } from "@/lib/club-date";

type CourseData = {
  course: { name: string; coach_id?: string; staff?: { full_name: string }; status: string; short_description?: string; capacity: number };
  sessions: Array<{ id: string; day_of_week: number; start_time: string; end_time: string; room?: string }>;
  subscriptions: Array<{ id: string; member_id: string; status: string; amount: number; members?: { full_name: string; phone?: string } }>;
  attendance: Array<{ member_id: string; status: string; attended_at: string }>;
  coaches: Array<{ id: string; full_name: string }>; canManage: boolean; canTrack: boolean; revenue: number;
};
const days = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

export default function CourseDetails() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = useState<CourseData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"coach" | "session" | "attendance" | null>(null);
  const path = `/api/courses/${id}`;
  const load = useCallback((signal?: AbortSignal) => fetch(path, { signal }).then(async response => {
    const result = await response.json();
    if (response.ok) setData(result);
    else setError(result.error || "تعذر تحميل الدورة.");
  }).catch(() => { if (!signal?.aborted) setError("تعذر الاتصال بالخادم."); }), [path]);
  useEffect(() => {
    const request = new AbortController();
    void load(request.signal);
    return () => request.abort();
  }, [load]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(mode === "coach" ? path : `${path}/operations`, {
        method: mode === "coach" ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, operation: mode }),
      });
      const result = await response.json();
      if (!response.ok) { setNotice(result.error || "تعذر الحفظ."); return; }
      setNotice("تم حفظ التعديل.");
      setMode(null);
      await load();
    } catch { setNotice("تعذر الاتصال بالخادم."); }
    finally { setBusy(false); }
  }

  async function archive() {
    if (!confirm("هل تريد أرشفة الدورة وإخفاءها من التسجيل العام؟")) return;
    setBusy(true);
    try {
      const response = await fetch(path, { method: "DELETE" });
      if (response.ok) router.push("/dashboard/courses");
      else setNotice((await response.json()).error || "تعذر أرشفة الدورة.");
    } catch { setNotice("تعذر الاتصال بالخادم."); }
    finally { setBusy(false); }
  }

  if (error) return <AdminShell title="تفاصيل الدورة"><ErrorState message={error} /></AdminShell>;
  if (!data) return <AdminShell title="تفاصيل الدورة"><LoadingState /></AdminShell>;
  const c = data.course;
  const activeMembers = [...new Map(data.subscriptions.filter(row => row.status === "نشط").map(row => [row.member_id, row])).values()];
  return <AdminShell active="/dashboard/courses" title={c.name} action={<div className="header-actions">
    <Link className="secondary-button" href="/dashboard/courses">عودة للدورات</Link>
    {data.canManage && c.status !== "مؤرشف" && <button className="secondary-button" disabled={busy} onClick={archive}>أرشفة</button>}
  </div>}>
    {notice && <p role="status" className="notice">{notice}</p>}
    <section className="data-grid">
      <article className="panel"><h3>الحالة</h3><StatusBadge>{c.status}</StatusBadge><p>{c.short_description}</p></article>
      <article className="panel"><h3>الكابتن</h3><p>{c.staff?.full_name || "غير محدد"}</p></article>
      {data.canTrack && <article className="panel"><h3>السعة والاشتراك</h3><strong>{activeMembers.length} / {c.capacity}</strong><p>{money(data.revenue)} صافي الدفعات المحصّلة للدورة</p></article>}
    </section>
    {data.canTrack && <div className="finance-filters">
      {data.canManage && <button className="secondary-button" onClick={() => setMode("coach")}>تعيين الكابتن</button>}
      <button className="secondary-button" onClick={() => setMode("session")}>إضافة حصة</button>
      <button className="secondary-button" onClick={() => setMode("attendance")} disabled={!data.sessions.length || !activeMembers.length}>تسجيل الحضور</button>
    </div>}
    {mode && <article className="panel"><form key={mode} className="data-form" onSubmit={save}>
      {mode === "coach" && <label>الكابتن<select name="coach_id" defaultValue={c.coach_id ?? ""} required><option value="">اختر الكابتن</option>
        {data.coaches.map(row => <option key={row.id} value={row.id}>{row.full_name}</option>)}</select></label>}
      {mode === "session" && <>
        <label>اليوم<select name="day">{days.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label>
        <label>بداية الحصة<input type="time" name="starts" required /></label><label>نهاية الحصة<input type="time" name="ends" required /></label>
        <label>القاعة<input name="room" /></label>
      </>}
      {mode === "attendance" && <>
        <label>الحصة<select name="sessionId" required>{data.sessions.map(row =>
          <option key={row.id} value={row.id}>{days[row.day_of_week]} · {row.start_time?.slice(0, 5)}</option>)}</select></label>
        <label>المتدرب<select name="memberId" required>{activeMembers.map(row =>
          <option key={row.member_id} value={row.member_id}>{row.members?.full_name || "متدرب"}</option>)}</select></label>
        <label>التاريخ<input type="date" name="date" max={clubDate()} defaultValue={clubDate()} required /></label>
        <label>الحالة<select name="status"><option>حاضر</option><option>غائب</option><option>معتذر</option><option>متأخر</option></select></label>
      </>}
      <button className="primary-button" disabled={busy}>{busy ? "جارِ الحفظ…" : "حفظ"}</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => setMode(null)}>إلغاء</button>
    </form></article>}
    <section className="split-grid">
      <article className="panel"><h2>مواعيد الحصص</h2><div className="data-list">{data.sessions.map(row => <div key={row.id}>
        <b>{days[row.day_of_week]} · {row.start_time?.slice(0, 5)} — {row.end_time?.slice(0, 5)}</b><span>{row.room || "قاعة النادي"}</span>
      </div>)}{!data.sessions.length && <p>لم تُضف حصص بعد.</p>}</div></article>
      <article className="panel"><h2>الحضور</h2><div className="data-list">{data.attendance.map((row, index) =>
        <div key={`${row.member_id}-${index}`}><b>{activeMembers.find(member => member.member_id === row.member_id)?.members?.full_name || "متدرب"}</b>
          <span>{clubDate(new Date(row.attended_at))} · {row.status}</span></div>
      )}{!data.attendance.length && <p>ما في حضور مسجّل.</p>}</div></article>
    </section>
    {data.canTrack && <article className="panel table-card"><h2>المتدربون المسجلون</h2>
      <div className="data-table"><table><thead><tr><th>المتدرب</th><th>الهاتف</th><th>الحالة</th><th>الاشتراك</th></tr></thead>
        <tbody>{data.subscriptions.map(row => <tr key={row.id}><td>{row.members?.full_name || "متدرب"}</td>
          <td>{row.members?.phone || "—"}</td><td><StatusBadge>{row.status}</StatusBadge></td><td>{money(row.amount)}</td></tr>)}</tbody>
      </table>{!data.subscriptions.length && <p className="data-state">لا يوجد مشتركون حتى الآن.</p>}</div>
    </article>}
  </AdminShell>;
}
