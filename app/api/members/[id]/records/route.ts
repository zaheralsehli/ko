import { audit, isUuid, text } from "@/lib/api-utils";
import { requireRole } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";

function numericField(value: unknown, min: number, max: number) {
  if (value === "" || value == null) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : undefined;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, ["admin", "coach"]);
  if (auth.response) return auth.response;
  const { id } = await params;
  if (!isUuid(id)) return Response.json({ error: "معرّف المتدرب غير صالح." }, { status: 400 });
  const body = await request.json().catch(() => null);
  const actor = auth.session!;
  let table: string;
  let fields: object;
  if (body?.kind === "progress") {
    const weight = numericField(body.weight, 0.01, 9999);
    const notes = text(body.notes, 1000);
    if (weight === undefined || (!weight && !notes)) return Response.json({ error: "أدخل وزنًا صالحًا أو ملاحظة." }, { status: 400 });
    table = "progress_logs";
    fields = { weight, notes: notes || null };
  } else if (body?.kind === "measurements") {
    const values = [numericField(body.waist, 0.01, 9999), numericField(body.hip, 0.01, 9999), numericField(body.fat, 0, 100)];
    if (values.includes(undefined) || values.every(value => value === null)) return Response.json({ error: "أدخل قياسًا صالحًا على الأقل." }, { status: 400 });
    table = "measurements";
    fields = { waist_cm: values[0], hip_cm: values[1], body_fat_percent: values[2] };
  } else if (body?.kind === "note") {
    const note = text(body.note, 2000);
    if (!note) return Response.json({ error: "اكتب الملاحظة أولًا." }, { status: 400 });
    table = "member_notes";
    fields = { note, coach_id: actor.staffId, visibility: actor.role === "coach" ? "coach" : "admin" };
  } else {
    return Response.json({ error: "نوع السجل غير صالح." }, { status: 400 });
  }

  try {
    assertWriteAccess();
    const memberResponse = await supabaseRest(`members?archived_at=is.null&select=id,assigned_coach_id&id=eq.${id}&limit=1`);
    if (!memberResponse.ok) throw new Error();
    const [member] = await memberResponse.json();
    if (!member) return Response.json({ error: "المتدرب غير موجود." }, { status: 404 });
    if (actor.role === "coach" && (!actor.staffId || member.assigned_coach_id !== actor.staffId)) {
      return Response.json({ error: "هذا المتدرب غير مخصص لك." }, { status: 403 });
    }
    const result = await supabaseRest(table, {
      method: "POST", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ member_id: id, ...fields }),
    });
    if (!result.ok) throw new Error();
    const [record] = await result.json();
    await audit(actor.id, "create_member_record", table, record.id, { memberId: id });
    return Response.json({ record }, { status: 201 });
  } catch {
    return Response.json({ error: "تعذر حفظ السجل." }, { status: 503 });
  }
}
