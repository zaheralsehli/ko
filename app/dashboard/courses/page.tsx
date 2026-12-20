"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { AdminShell, EmptyState, ErrorState, LoadingState, StatusBadge, money } from "@/app/_components/admin-shell";

type Course = {
  id: string; course_code?: string; name: string; category?: string; level?: string; schedule?: string;
  monthly_price: number; capacity: number; status: string; enrolledCount: number;
  staff?: { full_name?: string } | null; sessions?: Array<{ start_time: string; end_time: string }>;
};
type CourseList = { canCreate:boolean; courses: Course[]; canManage: boolean; coaches: Array<{ id: string; full_name: string }> };

export default function DashboardCourses() {
  const [data, setData] = useState<CourseList | null>(null);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/courses").then(async response => {
      const result = await response.json();
      if (response.ok) setData(result);
      else setError(result.error || "تعذر تحميل الدورات.");
    }).catch(() => setError("تعذر الاتصال بالخادم."));
  }, []);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setFormError("");
    try {
      const response = await fetch("/api/courses", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({...Object.fromEntries(form.entries()),days:form.getAll("days")}),
      });
      const result = await response.json();
      if (!response.ok) { setFormError(result.error || "تعذر إضافة الدورة."); return; }
      const coach = data?.coaches.find(row => row.id === result.course.coach_id);
      setData(value => value && ({
        ...value, courses: [{ ...result.course, staff: coach, enrolledCount: 0 }, ...value.courses],
      }));
      setQ("");setEditing(false);
    } catch {
      setFormError("تعذر الاتصال بالخادم.");
    } finally {
      setBusy(false);
    }
  }
  const rows = data?.courses.filter(course => `${course.name} ${course.course_code || ""} ${course.staff?.full_name || ""}`.includes(q)) ?? [];
  return <AdminShell active="/dashboard/courses" title="إدارة الدورات" subtitle="الدورات والسعة والمشتركون والحضور"
    action={<div className="header-actions">
      <Link className="secondary-button" href="/courses">عرض الموقع العام</Link>
      {data?.canCreate && <button className="primary-button" onClick={() => setEditing(value => !value)}>إضافة دورة</button>}
    </div>}>
    {editing && <article className="panel"><h2>دورة جديدة</h2>
      <form className="data-form" onSubmit={create}>
        <label>اسم الدورة<input name="name" required /></label>
        <fieldset className="wide"><legend>أيام التدريب</legend>
          {["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"].map((day,i)=>
            <label key={day} className="check-field"><input type="checkbox" name="days" value={i}/>{day}</label>)}
        </fieldset>
        <label>بداية الحصة<input type="time" name="start" required/></label>
        <label>نهاية الحصة<input type="time" name="end" required/></label>
        <label>الكابتن<select name="coach_id" defaultValue="" required><option value="">اختر الكابتن</option>
          {data?.coaches.map(coach => <option key={coach.id} value={coach.id}>{coach.full_name}</option>)}
        </select></label>
        <label>السعة<input name="capacity" type="number" min="1" defaultValue="20" required /></label>
        <label>السعر الشهري<input name="monthly_price" type="number" min="0" required /></label>
        {formError && <p role="alert">{formError}</p>}
        <button className="primary-button" disabled={busy || !data?.coaches.length}>{busy ? "جارِ الحفظ…" : "حفظ الدورة"}</button>
      </form></article>}
    <div className="data-toolbar"><input value={q} onChange={event => setQ(event.target.value)} placeholder="ابحث باسم الدورة أو الكوتش" /></div>
    {error ? <ErrorState message={error} /> : !data ? <LoadingState /> : !rows.length
      ? <EmptyState title="لا توجد دورات مطابقة" detail="راجع البحث أو أضف دورة." />
      : <div className="data-table table-card"><table>
        <thead><tr><th>الدورة</th><th>الكوتش</th><th>الجدول</th><th>المشتركون</th><th>السعر</th><th>الحالة</th><th /></tr></thead>
        <tbody>{rows.map(course => <tr key={course.id}>
          <td><b>{course.name}</b><small>{course.course_code || course.category || "دورة"} · {course.level || "كل المستويات"}</small></td>
          <td>{course.staff?.full_name || "غير محدد"}</td>
          <td>{course.schedule || (course.sessions?.length ? course.sessions.map(s => `${s.start_time.slice(0, 5)}–${s.end_time.slice(0, 5)}`).join(" · ") : "لم يحدد")}</td>
          <td>{course.enrolledCount} / {course.capacity}</td><td>{money(course.monthly_price)}
            {data.canManage && <details><summary>تعديل السعر</summary>
              <form className="data-form" onSubmit={async e=>{
                e.preventDefault();
                const form=e.currentTarget;
                const price=Number(new FormData(form).get("price"));
                setBusy(true);setError("");
                try {
                  const response=await fetch("/api/courses/"+course.id,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({monthly_price:price})});
                  const result=await response.json();
                  if(!response.ok) throw Error(result.error||"تعذر حفظ السعر.");
                  setData(old=>old&&({...old,courses:old.courses.map(c=>c.id===course.id?{...c,monthly_price:result.course.monthly_price}:c)}));
                  form.closest("details")?.removeAttribute("open");
                } catch {setError("تعذر حفظ السعر. حدّث الصفحة وحاول مجدداً.");}
                finally {setBusy(false);}
              }}>
                <label>السعر الشهري بالليرة الجديدة<input name="price" type="number" min="0.01" max="999999999999" step="0.01" defaultValue={course.monthly_price} required /></label>
                <small>ينطبق على الاشتراكات والتجديدات القادمة فقط.</small>
                <button className="secondary-button" disabled={busy}>حفظ السعر</button>
              </form></details>}
          </td><td><StatusBadge>{course.status}</StatusBadge></td>
          <td><Link href={`/dashboard/courses/${course.id}`}>عرض التفاصيل</Link></td>
        </tr>)}</tbody>
      </table></div>}
  </AdminShell>;
}
