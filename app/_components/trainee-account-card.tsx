"use client";

import { useCallback, useEffect, useState } from "react";

type Account = { username: string | null; canEdit: boolean; qr: string; link: string };

/** Staff view of a trainee's login and QR card: create the account, set a new PIN, print the card. */
export function TraineeAccountCard({ memberId, name }: { memberId: string; name: string }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [issued, setIssued] = useState<{ username: string; pin: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const response = await fetch(`/api/members/${memberId}/account`, { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error);
    setAccount(body);
  }, [memberId]);
  useEffect(() => {
    // A trainee created a moment ago: the members page left the first PIN here.
    const key = `ko-new-account-${memberId}`;
    const saved = sessionStorage.getItem(key);
    if (saved) { try { setIssued(JSON.parse(saved)); } catch { /* ignore */ } sessionStorage.removeItem(key); }
    load().catch(reason => setError(reason instanceof Error && reason.message ? reason.message : "تعذر تحميل الحساب."));
  }, [load, memberId]);

  async function act(action?: string) {
    if (busy) return;
    if (action === "revoke-qr" && !window.confirm("إيقاف الكود الحالي وإصدار كود جديد؟ الكود القديم ما عاد يشتغل.")) return;
    if (!action && account?.username && !window.confirm("إعطاء رمز دخول جديد؟ الرمز القديم ما عاد يشتغل.")) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/members/${memberId}/account`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      if (!action) setIssued({ username: body.username, pin: body.pin });
      await load();
    } catch (reason) { setError(reason instanceof Error && reason.message ? reason.message : "تعذر الحفظ."); } finally { setBusy(false); }
  }

  if (!account) return <article className="panel trainee-account">{error || "جارٍ تحميل حساب المتدرب…"}</article>;
  return <article className="panel trainee-account">
    <div className="panel-heading"><h2>حساب المتدرب وكود الحضور</h2>{account.username && <b dir="ltr">{account.username}</b>}</div>
    <div className="trainee-account-body">
      <div className="qr-box" dangerouslySetInnerHTML={{ __html: account.qr }} />
      <div>
        {issued ? <div className="issued-pin" role="status">
          <p>أعطِ المتدرب هالمعلومات (الرمز بيبيّن هلق بس):</p>
          <dl><div><dt>اسم المستخدم</dt><dd dir="ltr">{issued.username}</dd></div><div><dt>الرمز</dt><dd dir="ltr">{issued.pin}</dd></div></dl>
          <small>بيدخل من صفحة تسجيل الدخول، وبيطلعلو كود الحضور مباشرة.</small>
        </div> : account.username
          ? <p>للمتدرب حساب باسم <b dir="ltr">{account.username}</b>. إذا نسي الرمز اعطه رمز جديد.</p>
          : <p>ما في حساب لهالمتدرب بعد. اعمل حساب ليقدر يشوف معلوماته وكود حضوره على جواله.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {account.canEdit && <div className="form-actions">
          <button className="primary-button" disabled={busy} onClick={() => act()}>{account.username ? "رمز دخول جديد" : "إنشاء حساب للمتدرب"}</button>
          <button className="secondary-button" onClick={() => window.print()}>طباعة بطاقة</button>
          <button className="secondary-button danger" disabled={busy} onClick={() => act("revoke-qr")}>إيقاف الكود وإصدار جديد</button>
        </div>}
      </div>
    </div>
    <div className="print-card" aria-hidden="true">
      <img src="/ko-mark.png" alt="" width="60" height="60" />
      <h3>{name}</h3>
      <div className="qr-box" dangerouslySetInnerHTML={{ __html: account.qr }} />
      {account.username && <p dir="ltr">{account.username}{issued ? ` · ${issued.pin}` : ""}</p>}
      <small>KO Fighters · كود الحضور</small>
    </div>
  </article>;
}
