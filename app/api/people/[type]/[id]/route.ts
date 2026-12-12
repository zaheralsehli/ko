import { isUuid, text } from "@/lib/api-utils";
import { isCalendarDate, clubDate } from "@/lib/club-date";
import { denied, personAccess } from "@/lib/person-access";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";
import { removeImage } from "@/lib/uploads";

type Context = { params: Promise<{ type: string; id: string }> };
const results = new Set(["gold", "silver", "bronze", "fourth", "participation", "other"]);
const levels = new Set(["club", "local", "national", "arab", "asian", "international"]);

async function rows<T = Record<string, unknown>>(path: string): Promise<T[]> {
  const response = await supabaseRest(path);
  if (!response.ok) throw new Error(path);
  return response.json();
}

function ageOf(birth: unknown) {
  if (typeof birth !== "string" || !isCalendarDate(birth)) return null;
  const today = clubDate();
  let age = Number(today.slice(0, 4)) - Number(birth.slice(0, 4));
  if (today.slice(5) < birth.slice(5)) age -= 1;
  return age >= 0 && age < 120 ? age : null;
}

export async function GET(request: Request, context: Context) {
  const { type, id } = await context.params;
  const { access, response } = await personAccess(request, type, id);
  if (response) return response;
  const owner = `owner_type=eq.${access.type}&owner_id=eq.${id}`;
  try {
    const voucherFields = "id,voucher_number,voucher_type,direction,status,amount,occurred_at,title,category";
    const [photos, championships, weights, progress, memberVouchers, staffVouchers, salaries] = await Promise.all([
      rows(`person_photos?select=id,championship_id,caption,is_primary,width,height,created_at&${owner}&order=is_primary.desc,created_at.desc`),
      rows(`championships?select=*&${owner}&order=held_on.desc`),
      rows<{ weight_kg: number; measured_on: string }>(`person_weights?select=weight_kg,measured_on&${owner}&order=measured_on.desc&limit=60`),
      access.type === "member" ? rows<{ weight: number; logged_at: string }>(`progress_logs?select=weight,logged_at&member_id=eq.${id}&weight=not.is.null&order=logged_at.desc&limit=60`) : Promise.resolve([]),
      access.canSeeFinance && access.type === "member" ? rows(`financial_vouchers?select=${voucherFields}&member_id=eq.${id}&order=occurred_at.desc&limit=300`) : Promise.resolve([]),
      access.canSeeFinance && access.type === "staff" ? rows(`financial_vouchers?select=${voucherFields}&coach_id=eq.${id}&order=occurred_at.desc&limit=300`) : Promise.resolve([]),
      access.canSeeFinance && access.type === "staff" ? rows<{ voucher: string }>(`salary_payments?select=voucher&employee=eq.${id}`).catch(() => []) : Promise.resolve([]),
    ]);
    let vouchers = [...memberVouchers, ...staffVouchers] as Array<Record<string, unknown>>;
    if (salaries.length) {
      const known = new Set(vouchers.map(v => v.id));
      const extra = await rows(`financial_vouchers?select=${voucherFields}&id=in.(${salaries.map(s => s.voucher).join(",")})`);
      vouchers = [...vouchers, ...extra.filter(v => !known.has(v.id))]
        .sort((a, b) => String(b.occurred_at).localeCompare(String(a.occurred_at)));
    }
    const posted = vouchers.filter(v => ["approved", "paid", "partially_paid"].includes(String(v.status)));
    const sum = (direction: string) => posted.filter(v => v.direction === direction).reduce((total, v) => total + Number(v.amount), 0);
    const weightHistory = [
      ...weights.map(w => ({ weight: Number(w.weight_kg), date: w.measured_on })),
      ...progress.map(p => ({ weight: Number(p.weight), date: String(p.logged_at).slice(0, 10) })),
    ].sort((a, b) => b.date.localeCompare(a.date));
    const medals = { gold: 0, silver: 0, bronze: 0 } as Record<string, number>;
    for (const c of championships) if (String(c.result) in medals) medals[String(c.result)] += 1;
    return Response.json({
      type: access.type, person: access.person, age: ageOf(access.person.birth_date),
      canEdit: access.canEdit, canSeeFinance: access.canSeeFinance,
      photos: photos.filter(p => !p.championship_id),
      championships: championships.map(c => ({ ...c, photos: photos.filter(p => p.championship_id === c.id) })),
      medals, weightHistory,
      finance: access.canSeeFinance ? { vouchers, income: sum("income"), expense: sum("expense") } : null,
    });
  } catch (error) {
    console.error("people/[type]/[id]/route.ts", error);
    return Response.json({ error: "تعذر تحميل الأرشيف." }, { status: 503 });
  }
}

function num(value: unknown, min: number, max: number) {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 10) / 10 : undefined;
}

export async function POST(request: Request, context: Context) {
  const { type, id } = await context.params;
  const { access, response } = await personAccess(request, type, id);
  if (response) return response;
  if (!access.canEdit) return denied();
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const action = text(body?.action, 30);
  const owner = { owner_type: access.type, owner_id: id };
  const bad = (message = "تحقق من الحقول.") => Response.json({ error: message }, { status: 400 });
  const write = async (path: string, init: RequestInit) => {
    const result = await supabaseRest(path, { ...init, headers: { Prefer: "return=representation", ...(init.headers ?? {}) } });
    if (!result.ok) throw new Error(await result.text());
    const raw = await result.text();
    return raw ? JSON.parse(raw) : null;
  };
  try {
    assertWriteAccess();
    if (action === "profile") {
      const birth = text(body?.birth_date, 10);
      const height = num(body?.height_cm, 50, 250);
      const weight = num(body?.weight_kg, 15, 250);
      if ((birth && (!isCalendarDate(birth) || birth > clubDate())) || height === undefined || weight === undefined) return bad("تحقق من تاريخ الميلاد والطول والوزن.");
      const gender = text(body?.gender, 10);
      if (gender && !["ذكر", "أنثى"].includes(gender)) return bad();
      const patch = {
        birth_date: birth || null, height_cm: height, weight_kg: weight, gender: gender || null,
        weight_class: text(body?.weight_class, 40) || null, belt: text(body?.belt, 40) || null,
        sport: text(body?.sport, 60) || null, bio: text(body?.bio, 1200) || null,
      };
      await write(`${access.type === "member" ? "members" : "staff"}?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(patch) });
      if (weight !== null && Number(access.person.weight_kg ?? 0) !== weight) {
        await write("person_weights", { method: "POST", body: JSON.stringify({ ...owner, weight_kg: weight, measured_on: clubDate(), recorded_by: access.session.id }) });
      }
      return Response.json({ ok: true });
    }
    if (action === "weight") {
      const weight = num(body?.weight_kg, 15, 250);
      const day = text(body?.measured_on, 10) || clubDate();
      if (!weight || !isCalendarDate(day) || day > clubDate()) return bad("أدخل وزناً صحيحاً وتاريخاً غير مستقبلي.");
      await write("person_weights", { method: "POST", body: JSON.stringify({ ...owner, weight_kg: weight, measured_on: day, recorded_by: access.session.id }) });
      if (day === clubDate()) await write(`${access.type === "member" ? "members" : "staff"}?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ weight_kg: weight }) });
      return Response.json({ ok: true }, { status: 201 });
    }
    if (action === "championship") {
      const champ = {
        title: text(body?.title, 160), held_on: text(body?.held_on, 10), location: text(body?.location, 120) || null,
        organizer: text(body?.organizer, 120) || null, level: text(body?.level, 20) || null, sport: text(body?.sport, 60) || null,
        weight_class: text(body?.weight_class, 40) || null, belt: text(body?.belt, 40) || null,
        result: text(body?.result, 20), placement: text(body?.placement, 60) || null, notes: text(body?.notes, 1200) || null,
      };
      if (champ.title.length < 2 || !isCalendarDate(champ.held_on) || !results.has(champ.result) || (champ.level && !levels.has(champ.level))) return bad("أدخل اسم البطولة وتاريخها والنتيجة.");
      const existing = text(body?.id, 40);
      if (existing) {
        if (!isUuid(existing)) return bad();
        const [row] = await write(`championships?id=eq.${existing}&owner_type=eq.${access.type}&owner_id=eq.${id}`, { method: "PATCH", body: JSON.stringify(champ) });
        return row ? Response.json({ championship: row }) : bad("البطولة غير موجودة.");
      }
      const [row] = await write("championships", { method: "POST", body: JSON.stringify({ ...owner, ...champ, created_by: access.session.id }) });
      return Response.json({ championship: row }, { status: 201 });
    }
    if (action === "delete-championship") {
      const target = text(body?.id, 40);
      if (!isUuid(target)) return bad();
      const photos = await rows<{ file_name: string }>(`person_photos?select=file_name&championship_id=eq.${target}&owner_type=eq.${access.type}&owner_id=eq.${id}`);
      await write(`championships?id=eq.${target}&owner_type=eq.${access.type}&owner_id=eq.${id}`, { method: "DELETE" });
      await Promise.all(photos.map(p => removeImage(p.file_name).catch(() => undefined)));
      return Response.json({ ok: true });
    }
    if (action === "photo") {
      const target = text(body?.id, 40);
      if (!isUuid(target)) return bad();
      const scope = `id=eq.${target}&owner_type=eq.${access.type}&owner_id=eq.${id}`;
      if (body?.remove === true) {
        const [photo] = await rows<{ file_name: string; is_primary: boolean }>(`person_photos?select=file_name,is_primary&${scope}`);
        if (!photo) return bad("الصورة غير موجودة.");
        await write(`person_photos?${scope}`, { method: "DELETE" });
        await removeImage(photo.file_name).catch(() => undefined);
        if (photo.is_primary) await write(`${access.type === "member" ? "members" : "staff"}?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ avatar_url: null }) });
        return Response.json({ ok: true });
      }
      if (body?.primary === true) {
        await write(`person_photos?owner_type=eq.${access.type}&owner_id=eq.${id}&is_primary=is.true`, { method: "PATCH", body: JSON.stringify({ is_primary: false }) });
        await write(`person_photos?${scope}`, { method: "PATCH", body: JSON.stringify({ is_primary: true }) });
        await write(`${access.type === "member" ? "members" : "staff"}?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ avatar_url: `/api/photos/${target}` }) });
        return Response.json({ ok: true });
      }
      await write(`person_photos?${scope}`, { method: "PATCH", body: JSON.stringify({ caption: text(body?.caption, 200) || null }) });
      return Response.json({ ok: true });
    }
    return bad("عملية غير معروفة.");
  } catch (error) {
    console.error("people/[type]/[id]/route.ts", error);
    return Response.json({ error: "تعذر الحفظ. أعد المحاولة." }, { status: 503 });
  }
}
