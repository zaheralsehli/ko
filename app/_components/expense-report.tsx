"use client";
import { ExcelButton } from "./excel-button";

import { useCallback, useEffect, useState } from "react";
import { money } from "@/app/_components/admin-shell";

type Row = { id: string | null; name: string; total: number; count: number; men: number; women: number; club: number; months: Record<string, number> };
type Report = { rows: Row[]; months: string[]; total: number; uncategorized: Array<{ id: string; title: string; amount: number; day: string }> };
type Category = { id: string; name: string };

const monthLabel = (month: string) => new Date(month + "-01T12:00:00").toLocaleDateString("ar-SY-u-nu-latn", { month: "long", year: "numeric" });

/** Expenses grouped by standard category, with merge tools for the administration. */
export function ExpenseReport({ from, to, admin, revision }: { from: string; to: string; admin: boolean; revision: number }) {
  const [report, setReport] = useState<Report | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [mergeFrom, setMergeFrom] = useState("");
  const [mergeInto, setMergeInto] = useState("");
  const [tick, setTick] = useState(0);
  const load = useCallback(async (signal: AbortSignal) => {
    const [reportResponse, categoryResponse] = await Promise.all([
      fetch(`/api/finance/categories/report?from=${from}&to=${to}`, { signal, cache: "no-store" }),
      fetch("/api/finance/categories", { signal, cache: "no-store" }),
    ]);
    const [reportData, categoryData] = await Promise.all([reportResponse.json(), categoryResponse.json()]);
    if (!reportResponse.ok) throw new Error(reportData.error);
    setReport(reportData);
    setCategories(categoryResponse.ok ? categoryData.categories : []);
  }, [from, to]);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error && reason.message ? reason.message : "تعذر تحميل التقرير."); });
    return () => controller.abort();
  }, [load, revision, tick]);

  async function act(body: object, success: string) {
    if (busy) return;
    setBusy(true); setNotice(""); setError("");
    try {
      const response = await fetch("/api/finance/categories", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setNotice(success); setMergeFrom(""); setMergeInto(""); setTick(value => value + 1);
    } catch (reason) { setError(reason instanceof Error && reason.message ? reason.message : "تعذر الحفظ."); } finally { setBusy(false); }
  }

  if (!report) return <article className="panel full"><h2>المصروفات حسب التصنيف</h2><p>{error || "جارٍ تحميل التقرير…"}</p></article>;
  const max = Math.max(1, ...report.rows.map(row => row.total));
  return <article className="panel full expense-report">
    <div className="panel-heading"><h2>المصروفات حسب التصنيف</h2><b>{money(report.total)}</b><ExcelButton label="تصدير المصروفات إلى Excel" url={`/api/finance/categories/report?from=${from}&to=${to}`} disabled={!from||!to||from>to} /></div>
    {notice && <p className="notice" role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {!report.rows.length ? <p>لا توجد مصروفات تشغيلية في هذه الفترة.</p> : <div className="expense-bars">
      {report.rows.map(row => <div className="expense-bar" key={row.id ?? "none"}>
        <div><b>{row.name}</b><small>{row.count} سند{row.men ? ` · الشباب ${money(row.men)}` : ""}{row.women ? ` · النساء ${money(row.women)}` : ""}{row.club ? ` · النادي ${money(row.club)}` : ""}</small></div>
        <span className="bar" style={{ inlineSize: `${Math.max(3, row.total / max * 100)}%` }} />
        <strong>{money(row.total)}</strong>
      </div>)}
    </div>}
    {report.months.length > 1 && <div className="table-scroll"><table className="finance-table">
      <thead><tr><th>التصنيف</th>{report.months.map(month => <th key={month}>{monthLabel(month)}</th>)}</tr></thead>
      <tbody>{report.rows.map(row => <tr key={row.id ?? "none"}><td>{row.name}</td>{report.months.map(month => <td key={month}>{money(row.months[month] ?? 0)}</td>)}</tr>)}</tbody>
    </table></div>}
    {admin && report.uncategorized.length > 0 && <section className="expense-admin">
      <h3>سندات بدون تصنيف ({report.uncategorized.length})</h3>
      {report.uncategorized.slice(0, 20).map(line => <div key={line.id} className="expense-assign">
        <span><b>{line.title}</b><small>{line.day} · {money(line.amount)}</small></span>
        <select defaultValue="" disabled={busy} onChange={event => event.target.value && act({ action: "assign", voucherId: line.id, categoryId: event.target.value }, "تم تصنيف السند.")}>
          <option value="">اختر التصنيف…</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select>
      </div>)}
    </section>}
    {admin && <details className="expense-admin">
      <summary>دمج تصنيفين متشابهين</summary>
      <p>كل سندات التصنيف الأول تنتقل للثاني، ويصير أي شخص بيكتب الاسم القديم يتسجّل تلقائياً تحت التصنيف الثاني.</p>
      <div className="expense-merge">
        <select value={mergeFrom} onChange={event => setMergeFrom(event.target.value)}><option value="">التصنيف المكرر…</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
        <span>←</span>
        <select value={mergeInto} onChange={event => setMergeInto(event.target.value)}><option value="">يُدمج في…</option>{categories.filter(category => category.id !== mergeFrom).map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
        <button className="primary-button" disabled={busy || !mergeFrom || !mergeInto}
          onClick={() => window.confirm("دمج التصنيفين؟ لا يمكن التراجع بسهولة.") && act({ action: "merge", from: mergeFrom, into: mergeInto }, "تم الدمج وتحديث التقارير.")}>دمج</button>
      </div>
    </details>}
  </article>;
}
