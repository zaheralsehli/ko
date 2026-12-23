"use client";
import { ClassBreaks } from "@/app/_components/class-breaks";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { money } from "@/app/_components/admin-shell";
import { PersonArchive } from "@/app/_components/person-archive";

type Me = {
  member: { resume_on?: string | null; id: string; full_name: string; member_code: string | null; login_username: string | null; avatar_url: string | null; belt: string | null; sport: string | null; weight_kg: number | null; staff: { full_name: string } | null };
  subscription: { start_date: string; end_date: string; amount: number; daysLeft: number; courses: { name: string; staff: { full_name: string } | null } | null } | null;
  lastSubscription: { end_date: string; courses: { name: string } | null } | null;
  attendance: Array<{ attended_at: string; method: string; status: string; courses: { name: string } | null }>;
  attendedThisMonth: number;
  payments: Array<{ id: string; voucher_number: string; occurred_at: string; amount: number; direction: string; title: string }>;
  medals: { gold: number; silver: number; bronze: number };
  qr: string;
};

const day = (value: string) => new Date(value).toLocaleDateString("ar-SY-u-nu-latn", { timeZone: "Asia/Damascus", weekday: "short", day: "numeric", month: "short" });
const time = (value: string) => new Date(value).toLocaleTimeString("ar-SY-u-nu-latn", { timeZone: "Asia/Damascus", hour: "numeric", minute: "2-digit" });

/** The trainee's own page: attendance QR first, then subscription, attendance and payments. */
import { PasswordSettings } from "@/app/_components/password-settings";

export default function TraineeHome() {
  const router = useRouter();
  const [data, setData] = useState<Me | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"qr" | "attendance" | "payments" | "profile">("qr");
  useEffect(() => {
    fetch("/api/me", { cache: "no-store" }).then(async response => {
      if (response.status === 401) { router.replace("/login?next=/me"); return; }
      const body = await response.json();
      if (response.status === 403) { router.replace("/login"); return; }
      if (!response.ok) throw new Error(body.error);
      setData(body);
    }).catch(reason => setError(reason instanceof Error && reason.message ? reason.message : "تعذر تحميل بياناتك."));
  }, [router]);
  async function logout() { await fetch("/api/auth/logout", { method: "POST" }); router.replace("/login"); }

  if (!data) return <main className="trainee-page" dir="rtl"><p className="trainee-loading">{error || "جارٍ تحميل حسابك…"}</p></main>;
  const m = data.member;
  const sub = data.subscription;
  return <main className="trainee-page" dir="rtl">
    <header className="trainee-top">
      <img src="/ko-mark.png" alt="KO" width="40" height="40" />
      <div><b>{m.full_name}</b><small>{m.login_username ?? m.member_code}</small></div>
      <button type="button" onClick={logout}>خروج</button>
    </header><ClassBreaks/>

    <section className={`trainee-status ${m.resume_on ? "ending" : sub ? (sub.daysLeft <= 5 ? "ending" : "active") : "expired"}`}>
      {m.resume_on ? <><b>اشتراكك مجمّد</b><span>العودة يوم {m.resume_on}</span></> : sub ? <>
        <b>اشتراكك فعّال</b>
        <span>{sub.courses?.name}{sub.courses?.staff ? ` · ${sub.courses.staff.full_name}` : ""}</span>
        <small>{sub.daysLeft === 0 ? "ينتهي اليوم" : `باقي ${sub.daysLeft} يوم · ينتهي ${sub.end_date}`}</small>
      </> : <>
        <b>ما في اشتراك فعّال</b>
        <span>{data.lastSubscription ? `آخر اشتراك: ${data.lastSubscription.courses?.name ?? ""} انتهى ${data.lastSubscription.end_date}` : "راجع الإدارة لتسجيل اشتراك"}</span>
      </>}
    </section>

    <nav className="trainee-tabs">
      <button className={tab === "qr" ? "active" : ""} onClick={() => setTab("qr")}>كود الحضور</button>
      <button className={tab === "attendance" ? "active" : ""} onClick={() => setTab("attendance")}>حضوري ({data.attendedThisMonth})</button>
      <button className={tab === "payments" ? "active" : ""} onClick={() => setTab("payments")}>دفعاتي</button>
      <button className={tab === "profile" ? "active" : ""} onClick={() => setTab("profile")}>ملفي</button>
    </nav>

    {tab === "qr" && !m.resume_on && <section className="trainee-card trainee-qr">
      <div className="qr-box" dangerouslySetInnerHTML={{ __html: data.qr }} />
      <p>اعرض هالكود للكابتن على الباب ليسجّل حضورك.</p>
      <small>نصيحة: خود لقطة شاشة للكود لتفتحه بسرعة حتى بدون إنترنت.</small>
    </section>}

    {tab === "attendance" && <section className="trainee-card">
      <h2>سجل الحضور</h2>
      {data.attendance.length ? <ul className="trainee-list">{data.attendance.map((a, i) => <li key={a.attended_at + i}>
        <span><b>{day(a.attended_at)}</b><small>{a.courses?.name ?? "حضور"}{a.method === "qr" ? " · بالكود" : ""}</small></span>
        <em>{a.method === "qr" ? time(a.attended_at) : a.status}</em>
      </li>)}</ul> : <p className="muted">ما في حضور مسجّل بعد.</p>}
    </section>}

    {tab === "payments" && <section className="trainee-card">
      <h2>دفعاتي</h2>
      {data.payments.length ? <ul className="trainee-list">{data.payments.map(p => <li key={p.id}>
        <span><b>{p.title}</b><small>{day(p.occurred_at)} · {p.voucher_number}</small></span>
        <em className={p.direction === "expense" ? "out" : "in"}>{p.direction === "expense" ? "−" : ""}{money(p.amount)}</em>
      </li>)}</ul> : <p className="muted">ما في دفعات مسجلة.</p>}
    </section>}

    <section className="trainee-card trainee-mini">
      <span><small>الحزام</small><b>{m.belt ?? "—"}</b></span>
      <span><small>الوزن</small><b>{m.weight_kg ? `${m.weight_kg} كغ` : "—"}</b></span>
      <span><small>الميداليات</small><b>🥇{data.medals.gold} 🥈{data.medals.silver} 🥉{data.medals.bronze}</b></span>
    </section>
    {tab === "profile" && <PasswordSettings pin={!!m.login_username} />}
    {tab === "profile" && <PersonArchive type="member" id={m.id} />}
  </main>;
}
