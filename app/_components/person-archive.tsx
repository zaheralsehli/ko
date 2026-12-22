"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { money } from "@/app/_components/admin-shell";

type Photo = { id: string; caption: string | null; is_primary: boolean; championship_id?: string | null };
type Championship = {
  id: string; title: string; held_on: string; location: string | null; organizer: string | null; level: string | null; sport: string | null;
  weight_class: string | null; belt: string | null; result: string; placement: string | null; notes: string | null; photos: Photo[];
};
type Voucher = { id: string; voucher_number: string; voucher_type: string; direction: string; status: string; amount: number; occurred_at: string; title: string; category: string };
type Archive = {
  type: "member" | "staff"; person: Record<string, string | number | null>; age: number | null; canEdit: boolean; canSeeFinance: boolean;
  photos: Photo[]; championships: Championship[]; medals: Record<string, number>; weightHistory: Array<{ weight: number; date: string }>;
  finance: { vouchers: Voucher[]; income: number; expense: number } | null;
};

export const resultLabels: Record<string, string> = { gold: "🥇 ذهبية", silver: "🥈 فضية", bronze: "🥉 برونزية", fourth: "المركز الرابع", participation: "مشاركة", other: "أخرى" };
const levelLabels: Record<string, string> = { club: "داخل النادي", local: "محلية", national: "وطنية", arab: "عربية", asian: "آسيوية", international: "دولية" };
const categoryLabels: Record<string, string> = {
  course_payment: "دفعة اشتراك", coach_commission: "عمولة", salary: "راتب", refund: "استرداد", store_sale: "مبيعات",
  operating_expense: "مصروف", other_income: "قبض", partner_distribution: "توزيع أرباح",
};
const photoUrl = (id: string) => `/api/photos/${id}`;

/** Shrinks big phone photos before upload: longest side 1600px, ~85% JPEG. */
async function shrink(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return { blob: file, width: 0, height: 0 };
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale), height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
  return { blob: blob ?? file, width, height };
}

export function PersonAvatar({ src, name, size = 64 }: { src?: string | null; name?: string | null; size?: number }) {
  return src
    ? <img className="person-avatar" src={src} alt={name ?? ""} width={size} height={size} loading="lazy" />
    : <span className="person-avatar placeholder" style={{ width: size, height: size }}>{name?.slice(0, 1) ?? "؟"}</span>;
}

export function PersonArchive({ type, id }: { type: "member" | "staff"; id: string }) {
  const [data, setData] = useState<Archive | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"profile" | "photos" | "championships" | "finance">("profile");
  const [editing, setEditing] = useState<Championship | "new" | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const load = useCallback(async () => {
    const response = await fetch(`/api/people/${type}/${id}`, { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    setData(result);
  }, [type, id]);
  useEffect(() => { load().catch(reason => setError(reason instanceof Error ? reason.message : "تعذر تحميل الأرشيف.")); }, [load]);

  async function post(body: object, success: string) {
    if (busy) return false;
    setBusy(true); setNotice(""); setError("");
    try {
      const response = await fetch(`/api/people/${type}/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setNotice(success); await load(); return true;
    } catch (reason) { setError(reason instanceof Error && reason.message ? reason.message : "تعذر الحفظ."); return false; } finally { setBusy(false); }
  }

  async function upload(files: FileList | null, championshipId?: string) {
    if (!files?.length || busy) return;
    setBusy(true); setNotice(""); setError("");
    let done = 0;
    try {
      for (const file of Array.from(files).slice(0, 20)) {
        const { blob, width, height } = await shrink(file);
        const form = new FormData();
        form.set("file", blob, "photo.jpg");
        form.set("width", String(width)); form.set("height", String(height));
        if (championshipId) form.set("championshipId", championshipId);
        const response = await fetch(`/api/people/${type}/${id}/photos`, { method: "POST", body: form });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        done += 1;
      }
      setNotice(`تم رفع ${done} ${done === 1 ? "صورة" : "صور"}.`);
    } catch (reason) {
      setError(`${done ? `رُفعت ${done} ثم ` : ""}${reason instanceof Error && reason.message ? reason.message : "تعذر رفع الصورة."}`);
    } finally { setBusy(false); await load().catch(() => undefined); }
  }

  function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void post({ action: "profile", ...Object.fromEntries(new FormData(event.currentTarget)) }, "تم حفظ البيانات.");
  }
  function saveWeight(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    void post({ action: "weight", ...Object.fromEntries(new FormData(form)) }, "تم تسجيل الوزن.").then(ok => ok && form.reset());
  }
  function saveChampionship(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    void post({ action: "championship", ...fields, id: editing !== "new" ? editing?.id : undefined }, "تم حفظ البطولة.").then(ok => ok && setEditing(null));
  }

  if (!data) return <section className="panel person-archive"><p>{error || "جارٍ تحميل الأرشيف…"}</p></section>;
  const p = data.person;
  const primary = data.photos.find(photo => photo.is_primary);
  const tabs = [["profile", "الملف الرياضي"], ["photos", `الصور (${data.photos.length})`], ["championships", `البطولات (${data.championships.length})`],
    ...(data.canSeeFinance ? [["finance", "الحركات المالية"]] : [])] as Array<[typeof tab, string]>;
  const latestWeight = data.weightHistory[0]?.weight ?? p.weight_kg;

  return <section className="person-archive">
    <header className="person-hero panel">
      <button type="button" className="person-hero-photo" onClick={() => primary && setViewer(primary.id)} aria-label="عرض الصورة">
        <PersonAvatar src={primary ? photoUrl(primary.id) : null} name={String(p.full_name ?? "")} size={96} />
      </button>
      <div className="person-hero-text">
        <h2>{p.full_name}</h2>
        <p>{[p.sport, p.belt && `حزام ${p.belt}`, p.weight_class && `فئة ${p.weight_class}`].filter(Boolean).join(" · ") || (data.type === "staff" ? p.job_title : "متدرب")}</p>
        <div className="person-facts">
          <span><small>العمر</small><b>{data.age ?? "—"}</b></span>
          <span><small>الوزن</small><b>{latestWeight ? `${latestWeight} كغ` : "—"}</b></span>
          <span><small>الطول</small><b>{p.height_cm ? `${p.height_cm} سم` : "—"}</b></span>
          <span><small>الميداليات</small><b>🥇{data.medals.gold} 🥈{data.medals.silver} 🥉{data.medals.bronze}</b></span>
        </div>
      </div>
    </header>
    <nav className="person-tabs" aria-label="أقسام الأرشيف">{tabs.map(([key, label]) =>
      <button key={key} type="button" className={tab === key ? "active" : ""} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}</nav>
    {notice && <p className="notice" role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}

    {tab === "profile" && <div className="person-grid">
      {data.canEdit ? <form className="panel data-form" onSubmit={saveProfile} key={JSON.stringify(p)}>
        <h3>البيانات الرياضية</h3>
        <label>تاريخ الميلاد<input type="date" name="birth_date" defaultValue={p.birth_date ?? ""} /></label>
        <label>الجنس<select name="gender" defaultValue={p.gender ?? ""}><option value="">—</option><option>ذكر</option><option>أنثى</option></select></label>
        <label>الطول (سم)<input type="number" name="height_cm" step="0.1" min="50" max="250" inputMode="decimal" defaultValue={p.height_cm ?? ""} /></label>
        <label>الوزن الحالي (كغ)<input type="number" name="weight_kg" step="0.1" min="15" max="250" inputMode="decimal" defaultValue={p.weight_kg ?? ""} /></label>
        <label>الرياضة<input name="sport" maxLength={60} placeholder="كيك بوكسينغ، كاراتيه…" defaultValue={p.sport ?? ""} /></label>
        <label>الحزام / المستوى<input name="belt" maxLength={40} defaultValue={p.belt ?? ""} /></label>
        <label>فئة الوزن<input name="weight_class" maxLength={40} placeholder="-67 كغ" defaultValue={p.weight_class ?? ""} /></label>
        <label className="wide">نبذة<textarea name="bio" rows={3} maxLength={1200} defaultValue={p.bio ?? ""} /></label>
        <button className="primary-button" disabled={busy}>حفظ</button>
      </form> : <article className="panel"><h3>البيانات الرياضية</h3><dl className="person-dl">
        <div><dt>تاريخ الميلاد</dt><dd>{p.birth_date ?? "—"}</dd></div><div><dt>الرياضة</dt><dd>{p.sport ?? "—"}</dd></div>
        <div><dt>الحزام</dt><dd>{p.belt ?? "—"}</dd></div><div><dt>فئة الوزن</dt><dd>{p.weight_class ?? "—"}</dd></div>
      </dl>{p.bio && <p>{p.bio}</p>}</article>}
      <article className="panel">
        <h3>سجل الوزن</h3>
        {data.canEdit && <form className="inline-form" onSubmit={saveWeight}>
          <input type="number" name="weight_kg" step="0.1" min="15" max="250" inputMode="decimal" placeholder="الوزن كغ" required />
          <input type="date" name="measured_on" />
          <button className="secondary-button" disabled={busy}>تسجيل</button>
        </form>}
        {data.weightHistory.length ? <ol className="weight-list">{data.weightHistory.slice(0, 24).map((w, index) => {
          const previous = data.weightHistory[index + 1]?.weight;
          const diff = previous ? Math.round((w.weight - previous) * 10) / 10 : 0;
          return <li key={w.date + index}><span>{w.date}</span><b>{w.weight} كغ</b>{diff !== 0 && <small className={diff > 0 ? "up" : "down"}>{diff > 0 ? "+" : ""}{diff}</small>}</li>;
        })}</ol> : <p className="muted">لا يوجد وزن مسجّل بعد.</p>}
      </article>
    </div>}

    {tab === "photos" && <article className="panel">
      <div className="panel-heading"><h3>معرض الصور</h3>{data.canEdit && <label className="primary-button upload-button">
        {busy ? "جارٍ الرفع…" : "إضافة صور"}<input type="file" accept="image/*" multiple hidden disabled={busy} onChange={event => { void upload(event.target.files); event.target.value = ""; }} />
      </label>}</div>
      {data.photos.length ? <div className="photo-grid">{data.photos.map(photo => <figure key={photo.id}>
        <button type="button" onClick={() => setViewer(photo.id)}><img src={photoUrl(photo.id)} alt={photo.caption ?? ""} loading="lazy" /></button>
        <figcaption>{photo.is_primary && <b>الصورة الأساسية</b>}{photo.caption}</figcaption>
        {data.canEdit && <div className="photo-actions">
          {!photo.is_primary && <button type="button" disabled={busy} onClick={() => post({ action: "photo", id: photo.id, primary: true }, "تم تعيين الصورة الأساسية.")}>أساسية</button>}
          <button type="button" disabled={busy} onClick={() => { const caption = window.prompt("وصف الصورة", photo.caption ?? ""); if (caption !== null) void post({ action: "photo", id: photo.id, caption }, "تم حفظ الوصف."); }}>وصف</button>
          <button type="button" className="danger" disabled={busy} onClick={() => window.confirm("حذف الصورة نهائياً؟") && post({ action: "photo", id: photo.id, remove: true }, "تم حذف الصورة.")}>حذف</button>
        </div>}
      </figure>)}</div> : <p className="muted">لا توجد صور بعد.{data.canEdit ? " ارفع صوراً من الجوال أو الكمبيوتر، وبتتصغّر تلقائياً قبل الرفع." : ""}</p>}
    </article>}

    {tab === "championships" && <article className="panel">
      <div className="panel-heading"><h3>أرشيف البطولات</h3>{data.canEdit && <button className="primary-button" onClick={() => setEditing("new")}>إضافة بطولة</button>}</div>
      {editing && <form className="data-form championship-form" onSubmit={saveChampionship} key={editing === "new" ? "new" : editing.id}>
        <label className="wide">اسم البطولة<input name="title" required maxLength={160} defaultValue={editing !== "new" ? editing.title : ""} /></label>
        <label>التاريخ<input type="date" name="held_on" required defaultValue={editing !== "new" ? editing.held_on : ""} /></label>
        <label>النتيجة<select name="result" required defaultValue={editing !== "new" ? editing.result : "gold"}>{Object.entries(resultLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>المستوى<select name="level" defaultValue={editing !== "new" ? editing.level ?? "" : ""}><option value="">—</option>{Object.entries(levelLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>المكان<input name="location" maxLength={120} defaultValue={editing !== "new" ? editing.location ?? "" : ""} /></label>
        <label>الجهة المنظمة<input name="organizer" maxLength={120} defaultValue={editing !== "new" ? editing.organizer ?? "" : ""} /></label>
        <label>الرياضة<input name="sport" maxLength={60} defaultValue={editing !== "new" ? editing.sport ?? "" : String(p.sport ?? "")} /></label>
        <label>فئة الوزن<input name="weight_class" maxLength={40} defaultValue={editing !== "new" ? editing.weight_class ?? "" : String(p.weight_class ?? "")} /></label>
        <label>الحزام<input name="belt" maxLength={40} defaultValue={editing !== "new" ? editing.belt ?? "" : String(p.belt ?? "")} /></label>
        <label>الترتيب / التفاصيل<input name="placement" maxLength={60} placeholder="نهائي، نصف نهائي…" defaultValue={editing !== "new" ? editing.placement ?? "" : ""} /></label>
        <label className="wide">ملاحظات<textarea name="notes" rows={2} maxLength={1200} defaultValue={editing !== "new" ? editing.notes ?? "" : ""} /></label>
        <div className="form-actions"><button className="primary-button" disabled={busy}>حفظ البطولة</button><button type="button" className="secondary-button" onClick={() => setEditing(null)}>إلغاء</button></div>
      </form>}
      {data.championships.length ? <div className="championship-list">{data.championships.map(c => <article key={c.id} className={`championship result-${c.result}`}>
        <header><span className="medal">{resultLabels[c.result]}</span><div><h4>{c.title}</h4>
          <small>{c.held_on}{c.location ? ` · ${c.location}` : ""}{c.level ? ` · ${levelLabels[c.level]}` : ""}{c.weight_class ? ` · ${c.weight_class}` : ""}{c.belt ? ` · ${c.belt}` : ""}</small></div></header>
        {(c.placement || c.organizer || c.notes) && <p>{[c.placement, c.organizer, c.notes].filter(Boolean).join(" · ")}</p>}
        {c.photos.length > 0 && <div className="photo-strip">{c.photos.map(photo => <button type="button" key={photo.id} onClick={() => setViewer(photo.id)}><img src={photoUrl(photo.id)} alt={c.title} loading="lazy" /></button>)}</div>}
        {data.canEdit && <footer>
          <label className="secondary-button upload-button">صور البطولة<input type="file" accept="image/*" multiple hidden disabled={busy} onChange={event => { void upload(event.target.files, c.id); event.target.value = ""; }} /></label>
          <button className="secondary-button" onClick={() => setEditing(c)}>تعديل</button>
          <button className="secondary-button danger" disabled={busy} onClick={() => window.confirm(`حذف «${c.title}» وصورها؟`) && post({ action: "delete-championship", id: c.id }, "تم حذف البطولة.")}>حذف</button>
        </footer>}
      </article>)}</div> : <p className="muted">لا توجد بطولات مسجّلة بعد.</p>}
    </article>}

    {tab === "finance" && data.finance && <article className="panel">
      <h3>الحركات المالية</h3>
      <div className="finance-mini-grid person-money"><span>المقبوض منه / الداخل<b>{money(data.finance.income)}</b></span><span>المصروف له<b>{money(data.finance.expense)}</b></span></div>
      {data.finance.vouchers.length ? <div className="voucher-cards">{data.finance.vouchers.map(v => <Link key={v.id} href={`/dashboard/finance/vouchers/${v.id}`} className={`voucher-card ${v.direction}`}>
        <span><b>{v.title}</b><small>{v.voucher_number} · {new Date(v.occurred_at).toLocaleDateString("ar-SY-u-nu-latn")} · {categoryLabels[v.category] ?? v.category}</small></span>
        <strong>{v.direction === "expense" ? "−" : "+"}{money(v.amount)}</strong>
      </Link>)}</div> : <p className="muted">لا توجد حركات مالية مرتبطة بهذا الشخص.</p>}
    </article>}

    {viewer && <div className="photo-viewer" role="dialog" aria-modal="true" onClick={() => setViewer(null)}>
      <img src={photoUrl(viewer)} alt="" /><button type="button" aria-label="إغلاق">×</button>
    </div>}
  </section>;
}
