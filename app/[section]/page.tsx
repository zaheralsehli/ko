"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { AdminShell, EmptyState, ErrorState, LoadingState, money } from "@/app/_components/admin-shell";

import { useClubNavigation } from "@/app/_components/club-navigation";
import { PasswordSettings } from "@/app/_components/password-settings";

type Row = { id: string; name: string; detail: string; status: string; amount?: number };
const sections = { assets: "الأصول والمصروفات", settings: "إعدادات النادي" } as const;

export default function SectionPage() {
  const { section } = useParams<{ section: string }>();
  if (section !== "assets" && section !== "settings") return <main dir="rtl"><ErrorState message="القسم غير موجود." /></main>;
  return <Records section={section} />;
}

function Records({section}:{section:keyof typeof sections}) {
  const settings = section === "settings";
  const { viewer } = useClubNavigation();
  const role = viewer?.role;
  const accountOnly = settings && role !== "admin" && role !== "investor";
  const [records, setRecords] = useState<Row[] | null>(null);
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const load = useCallback((signal?: AbortSignal) => fetch(`/api/records/${section}`, { signal }).then(async response => {
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    setRecords(result.records);
    setError("");
  }).catch(() => {
    if (!signal?.aborted) setError("تعذر تحميل سجلات القسم أو صلاحية الوصول إليها.");
  }), [section]);
  useEffect(() => {
    if (accountOnly) return;
    const request = new AbortController();
    void load(request.signal);
    return () => request.abort();
  }, [load, accountOnly]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch(`/api/records/${section}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: form.get("name"), detail: form.get("detail"), amount: settings ? 0 : Number(form.get("amount")) }),
      });
      const result = await response.json();
      if (!response.ok) { setNotice(result.error || "تعذر الحفظ."); return; }
      setNotice("تم حفظ السجل.");
      setEditing(null);
      await load();
    } catch { setNotice("تعذر الاتصال بالخادم."); }
    finally { setBusy(false); }
  }

  if (accountOnly) return <AdminShell title="إعدادات الحساب" active="/settings">
    {role ? <PasswordSettings /> : <LoadingState />}
  </AdminShell>;
  const visible = records?.filter(row => `${row.name} ${row.detail}`.toLowerCase().includes(q.trim().toLowerCase())) ?? [];
  const selected = editing === "new" ? null : editing;
  return <AdminShell title={sections[section]} active={`/${section}`}
    action={<div className="header-actions">
      <button className="secondary-button" disabled={!records} onClick={() => window.print()}>طباعة أو حفظ كملف</button>
      <button className="primary-button" disabled={!records} onClick={() => setEditing("new")}>{settings ? "إضافة إعداد" : "إضافة سجل"}</button>
    </div>}>
    {settings && <PasswordSettings />}
    {notice && <p className="notice" role="status">{notice}</p>}
    {editing && <article className="panel"><form key={selected?.id ?? "new"} className="data-form" onSubmit={save}>
      <label>{settings ? "مفتاح الإعداد" : "الاسم"}<input name="name" defaultValue={selected?.name} readOnly={!!selected}
        pattern={settings ? "[a-z0-9_]+" : undefined} required /></label>
      <label>{settings ? "القيمة" : "الوصف"}<input name="detail" defaultValue={selected?.detail} /></label>
      {!settings && <label>المبلغ<input type="number" name="amount" min="0" required /></label>}
      <button className="primary-button" disabled={busy}>حفظ</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => setEditing(null)}>إلغاء</button>
    </form></article>}
    <div className="data-toolbar"><input value={q} onChange={event => setQ(event.target.value)} placeholder="البحث في السجلات" /></div>
    {error ? <ErrorState message={error} /> : !records ? <LoadingState /> : !visible.length
      ? <EmptyState title="لا توجد نتائج" detail="راجع البحث أو أضف سجلًا." />
      : <article className="panel table-card"><div className="data-table"><table>
        <thead><tr><th>{settings ? "المفتاح" : "الاسم"}</th><th>{settings ? "القيمة" : "الوصف"}</th><th>{settings ? "الإجراء" : "المبلغ"}</th></tr></thead>
        <tbody>{visible.map(row => <tr key={row.id}><td><b>{row.name}</b></td><td>{row.detail}</td><td>{settings
          ? <button className="secondary-button" onClick={() => setEditing(row)}>تعديل</button>
          : money(row.amount ?? 0)}</td></tr>)}</tbody>
      </table></div></article>}
  </AdminShell>;
}
