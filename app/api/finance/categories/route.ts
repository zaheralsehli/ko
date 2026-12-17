import { isUuid, text } from "@/lib/api-utils";
import { createCategory, loadCategories, resolveCategory } from "@/lib/expense-categories";
import { matchCategory, normalizeArabic } from "@/lib/arabic-normalize";
import { requireBilling, requireRole } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";

// List categories, or suggest the closest one for ?q=
export async function GET(request: Request) {
  const auth = await requireRole(request, ["admin", "coach", "investor"]);
  if (auth.response) return auth.response;
  if (auth.session!.role === "coach" && !auth.session!.supervisor) return Response.json({ error: "لا تملك صلاحية لهذه العملية." }, { status: 403 });
  try {
    const { categories, keys } = await loadCategories();
    const q = text(new URL(request.url).searchParams.get("q"), 60);
    const match = q ? matchCategory(q, keys) : null;
    const key = normalizeArabic(q);
    const startsWith = key ? keys.filter(k => k.keys.some(candidate => candidate.startsWith(key))).map(k => k.id) : [];
    return Response.json({
      categories: categories.map(({ id, name }) => ({ id, name })),
      suggestion: match ? { id: match.id, name: match.name, exact: match.exact } : null,
      startsWith,
    });
  } catch (error) {
    console.error("finance/categories/route.ts", error);
    return Response.json({ error: "تعذر تحميل تصنيفات المصروفات." }, { status: 503 });
  }
}

// create (admin or supervisor) | rename | merge (admin only)
export async function POST(request: Request) {
  const auth = await requireBilling(request);
  if (auth.response) return auth.response;
  const session = auth.session!;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const action = text(body?.action, 20);
  try {
    assertWriteAccess();
    if (action === "create") {
      const resolved = await resolveCategory({ categoryName: body?.name, confirmNew: body?.confirmNew });
      if (resolved.kind === "invalid") return Response.json({ error: "اكتب اسم تصنيف من حرفين على الأقل." }, { status: 400 });
      if (resolved.kind === "matched") return Response.json({ category: { id: resolved.id, name: resolved.name }, existing: true });
      if (resolved.kind === "suggest") return Response.json({ error: `يوجد تصنيف مشابه: ${resolved.name}`, suggestion: { id: resolved.id, name: resolved.name } }, { status: 409 });
      const row = await createCategory(resolved.name, session.id);
      return Response.json({ category: { id: row.id, name: row.name } }, { status: 201 });
    }
    if (session.role !== "admin") return Response.json({ error: "دمج التصنيفات وتعديلها للإدارة فقط." }, { status: 403 });
    if (action === "rename") {
      const id = text(body?.id, 40);
      const name = text(body?.name, 60);
      if (!isUuid(id) || normalizeArabic(name).length < 2) return Response.json({ error: "تحقق من الاسم." }, { status: 400 });
      const response = await supabaseRest(`expense_categories?id=eq.${id}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ name, normalized: normalizeArabic(name) }),
      });
      if (response.status === 409) return Response.json({ error: "يوجد تصنيف بنفس الاسم. استخدم الدمج." }, { status: 409 });
      if (!response.ok) throw new Error();
      return Response.json({ ok: true });
    }
    if (action === "assign") {
      const voucherId = text(body?.voucherId, 40);
      const categoryId = text(body?.categoryId, 40);
      if (!isUuid(voucherId) || !isUuid(categoryId)) return Response.json({ error: "اختر التصنيف." }, { status: 400 });
      const response = await supabaseRest("voucher_expense_categories?on_conflict=voucher_id", {
        method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ voucher_id: voucherId, category_id: categoryId, assigned_by: session.id }),
      });
      if (!response.ok) throw new Error();
      return Response.json({ ok: true });
    }
    if (action === "merge") {
      const from = text(body?.from, 40);
      const into = text(body?.into, 40);
      if (!isUuid(from) || !isUuid(into) || from === into) return Response.json({ error: "اختر تصنيفين مختلفين." }, { status: 400 });
      const response = await supabaseRest("rpc/finance_merge_expense_categories", {
        method: "POST", body: JSON.stringify({ p_from: from, p_into: into, p_actor: session.id }),
      });
      const result = await response.json();
      if (!response.ok && (await response.clone().json()).message==="Month closed") return Response.json({error:"الشهر المالي مقفل. راجع الإدارة لإعادة فتحه قبل التعديل."},{status:409});
      if (!response.ok) return Response.json({ error: "تعذر الدمج. تأكد أن التصنيفين فعّالان." }, { status: 400 });
      return Response.json(result);
    }
    return Response.json({ error: "عملية غير معروفة." }, { status: 400 });
  } catch (error) {
    console.error("finance/categories/route.ts", error);
    return Response.json({ error: "تعذر حفظ التصنيف." }, { status: 503 });
  }
}
