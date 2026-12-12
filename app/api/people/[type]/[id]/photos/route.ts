import { isUuid } from "@/lib/api-utils";
import { denied, personAccess } from "@/lib/person-access";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";
import { MAX_UPLOAD_BYTES, removeImage, saveImage, sniffImage } from "@/lib/uploads";

type Context = { params: Promise<{ type: string; id: string }> };

// Upload one photo to a person's gallery or to one of their championships.
export async function POST(request: Request, context: Context) {
  const { type, id } = await context.params;
  const { access, response } = await personAccess(request, type, id);
  if (response) return response;
  if (!access.canEdit) return denied();
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size < 1) return Response.json({ error: "اختر صورة." }, { status: 400 });
  if (file.size > MAX_UPLOAD_BYTES) return Response.json({ error: "حجم الصورة أكبر من ٨ ميغابايت." }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) return Response.json({ error: "الملف ليس صورة JPG أو PNG أو WEBP." }, { status: 415 });
  const championship = String(form?.get("championshipId") ?? "");
  const caption = String(form?.get("caption") ?? "").trim().slice(0, 200) || null;
  const width = Number(form?.get("width")) || null;
  const height = Number(form?.get("height")) || null;
  let saved = "";
  try {
    assertWriteAccess();
    if (championship) {
      if (!isUuid(championship)) return Response.json({ error: "البطولة غير صالحة." }, { status: 400 });
      const check = await supabaseRest(`championships?select=id&id=eq.${championship}&owner_type=eq.${access.type}&owner_id=eq.${id}`);
      if (!check.ok || !(await check.json()).length) return Response.json({ error: "البطولة غير موجودة." }, { status: 404 });
    }
    const existing = await supabaseRest(`person_photos?select=id&owner_type=eq.${access.type}&owner_id=eq.${id}&limit=300`);
    const count = existing.ok ? (await existing.json()).length : 0;
    if (count >= 300) return Response.json({ error: "وصل الأرشيف للحد الأعلى (٣٠٠ صورة)." }, { status: 409 });
    saved = await saveImage(bytes, kind.ext);
    const primary = !championship && count === 0;
    const insert = await supabaseRest("person_photos", {
      method: "POST", headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        owner_type: access.type, owner_id: id, championship_id: championship || null, file_name: saved, mime_type: kind.mime,
        size_bytes: bytes.length, width, height, caption, is_primary: primary, uploaded_by: access.session.id,
      }),
    });
    if (!insert.ok) throw new Error();
    const [row] = await insert.json();
    if (primary) {
      await supabaseRest(`${access.type === "member" ? "members" : "staff"}?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ avatar_url: `/api/photos/${row.id}` }) });
    }
    return Response.json({ photo: { id: row.id, caption: row.caption, is_primary: row.is_primary, championship_id: row.championship_id } }, { status: 201 });
  } catch (error) {
    console.error("people/[type]/[id]/photos/route.ts", error);
    if (saved) await removeImage(saved).catch(() => undefined);
    return Response.json({ error: "تعذر رفع الصورة." }, { status: 503 });
  }
}
