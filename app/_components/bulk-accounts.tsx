"use client";

import { useState } from "react";

type Issued = { id: string; name: string; code: string | null; username: string; pin: string };

/** Admin: give every trainee without a login an account, and print the list once. */
export function BulkAccounts() {
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<Issued[] | null>(null);
  const [error, setError] = useState("");
  async function run() {
    if (busy || !window.confirm("إنشاء حسابات لكل المتدربين اللي ما عندهم حساب؟ الرموز بتبيّن مرة وحدة، اطبعها أو صوّرها.")) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/members/accounts", { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setIssued(body.accounts);
      if (body.failed?.length) setError(`ما زبط لـ: ${body.failed.join("، ")}`);
    } catch (reason) { setError(reason instanceof Error && reason.message ? reason.message : "تعذر إنشاء الحسابات."); } finally { setBusy(false); }
  }
  return <article className="panel bulk-accounts">
    <div className="panel-heading"><h2>حسابات المتدربين</h2>
      <button className="secondary-button" disabled={busy} onClick={run}>{busy ? "جارٍ الإنشاء…" : "إنشاء حسابات للي ما عندهم"}</button></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {issued && (issued.length ? <>
      <p>اطبع القائمة وسلّم كل متدرب اسم المستخدم والرمز تبعه. الرموز ما بتبيّن مرة تانية (بتقدر تعطي رمز جديد من ملف المتدرب).</p>
      <table className="issued-table"><thead><tr><th>المتدرب</th><th>اسم المستخدم</th><th>الرمز</th></tr></thead>
        <tbody>{issued.map(row => <tr key={row.id}><td>{row.name}<small> {row.code}</small></td><td dir="ltr">{row.username}</td><td dir="ltr">{row.pin}</td></tr>)}</tbody></table>
      <button className="primary-button" onClick={() => window.print()}>طباعة</button>
    </> : <p className="muted">كل المتدربين عندهم حسابات.</p>)}
  </article>;
}
