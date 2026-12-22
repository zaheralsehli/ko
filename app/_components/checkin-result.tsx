"use client";

export type CheckinResult = {
  already: boolean; attendedAt: string;
  member: { id: string; name: string; code: string | null; avatar: string | null; inScope: boolean };
  subscription: { course: string | null; end: string; active: boolean; daysLeft: number | null } | null;
  state: "active" | "ending" | "expired" | "none";
};

const stateText: Record<CheckinResult["state"], string> = {
  active: "اشتراك فعّال", ending: "الاشتراك قرب يخلص", expired: "الاشتراك منتهي", none: "غير مسجّل بأي دورة",
};

/** Big green / amber / red card shown right after a QR scan. */
export function CheckinCard({ result }: { result: CheckinResult }) {
  const sub = result.subscription;
  return <article className={`checkin-card state-${result.state}`} role="status">
    {result.member.avatar
      ? <img src={result.member.avatar} alt="" width="84" height="84" />
      : <span className="checkin-initial">{result.member.name.slice(0, 1)}</span>}
    <div>
      <h2>{result.member.name}</h2>
      <p className="checkin-state">{stateText[result.state]}</p>
      {sub && <p>{sub.course ?? ""}{sub.active ? (sub.daysLeft === 0 ? " · ينتهي اليوم" : ` · باقي ${sub.daysLeft} يوم`) : ` · انتهى ${sub.end}`}</p>}
      <small>{result.already ? "مسجّل حضوره اليوم من قبل" : "تم تسجيل الحضور ✓"} · {new Date(result.attendedAt).toLocaleTimeString("ar-SY-u-nu-latn", { timeZone: "Asia/Damascus", hour: "numeric", minute: "2-digit" })}</small>
    </div>
  </article>;
}

export async function sendCheckin(code: string): Promise<{ ok: true; result: CheckinResult } | { ok: false; status: number; error: string }> {
  try {
    const response = await fetch("/api/attendance/checkin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
    const body = await response.json().catch(() => ({}));
    return response.ok ? { ok: true, result: body } : { ok: false, status: response.status, error: body.error || "تعذر تسجيل الحضور." };
  } catch {
    return { ok: false, status: 0, error: "ما في اتصال. جرّب مرة ثانية." };
  }
}
