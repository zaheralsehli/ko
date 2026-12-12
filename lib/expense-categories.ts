import { matchCategory, normalizeArabic, type CategoryKey } from "./arabic-normalize";
import { supabaseRest } from "./supabase-rest";

export type ExpenseCategory = { id: string; name: string; normalized: string; active: boolean; sort_order: number };

// Common club expenses, with the spellings people actually type.
const defaults: Array<[string, string[]]> = [
  ["إيجار", ["اجار", "أجار", "الإيجار", "ايجار الصالة"]],
  ["كهرباء", ["كهربا", "الكهربا", "فاتورة كهرباء", "امبيرات", "أمبير", "مولدة"]],
  ["مياه", ["مية", "مي", "ماء", "فاتورة مياه", "مويه"]],
  ["إنترنت واتصالات", ["انترنت", "نت", "رصيد", "اتصالات", "وحدات"]],
  ["شاي وقهوة وضيافة", ["شاي", "شاى", "قهوة", "قهوه", "ضيافة", "سكر", "متة"]],
  ["تنظيف ومنظفات", ["تنظيف", "منظفات", "عاملة تنظيف"]],
  ["صيانة وتصليح", ["صيانة", "صيانه", "تصليح", "تصليحات"]],
  ["معدات وأدوات رياضية", ["معدات", "ادوات", "أدوات رياضية", "تجهيزات"]],
  ["مازوت ومحروقات", ["مازوت", "بنزين", "محروقات", "غاز"]],
  ["مواصلات", ["تكسي", "تاكسي", "سرفيس", "اجرة", "أجرة طريق"]],
  ["قرطاسية وطباعة", ["قرطاسية", "طباعة", "ورق", "حبر"]],
  ["تسويق وإعلانات", ["اعلان", "إعلانات", "تسويق", "تمويل اعلان", "فيسبوك"]],
  ["بطولات ومشاركات", ["بطولة", "اشتراك بطولة", "رسوم بطولة"]],
  ["أخرى", ["اخرى", "متفرقات", "نثريات"]],
];

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await supabaseRest(path, init);
  if (!response.ok) throw new Error(`categories ${response.status} ${path.split("?")[0]} ${(await response.text()).slice(0, 300)}`);
  const body = await response.text();
  return (body ? JSON.parse(body) : undefined) as T;
}

/** Inserts the default list the first time the table is used. */
export async function ensureDefaultCategories() {
  const existing = await json<Array<{ id: string }>>("expense_categories?select=id&limit=1");
  if (existing.length) return;
  const rows = defaults.map(([name], index) => ({ name, normalized: normalizeArabic(name), sort_order: (index + 1) * 10 }));
  const inserted = await json<Array<{ id: string; normalized: string }>>("expense_categories?on_conflict=normalized", {
    method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" }, body: JSON.stringify(rows),
  });
  const byKey = new Map(inserted.map(row => [row.normalized, row.id]));
  const aliases = defaults.flatMap(([name, list]) => list.map(label => ({ label, normalized: normalizeArabic(label), category_id: byKey.get(normalizeArabic(name)) })))
    .filter(row => row.category_id && row.normalized);
  const unique = [...new Map(aliases.map(row => [row.normalized, row])).values()];
  if (unique.length) await json("expense_category_aliases?on_conflict=normalized", {
    method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify(unique),
  });
}

export async function loadCategories(): Promise<{ categories: ExpenseCategory[]; keys: CategoryKey[] }> {
  await ensureDefaultCategories();
  const [categories, aliases] = await Promise.all([
    json<ExpenseCategory[]>("expense_categories?select=id,name,normalized,active,sort_order&active=eq.true&order=sort_order.asc,name.asc"),
    json<Array<{ normalized: string; category_id: string }>>("expense_category_aliases?select=normalized,category_id"),
  ]);
  const keys = categories.map(category => ({
    id: category.id, name: category.name,
    keys: [category.normalized, ...aliases.filter(alias => alias.category_id === category.id).map(alias => alias.normalized)],
  }));
  return { categories, keys };
}

export type CategoryResolution =
  | { kind: "matched"; id: string; name: string }
  | { kind: "suggest"; id: string; name: string }
  | { kind: "new"; name: string }
  | { kind: "invalid" };

/** Decide which category an expense belongs to. A fuzzy guess is only a suggestion. */
export async function resolveCategory(input: { categoryId?: unknown; categoryName?: unknown; confirmNew?: unknown }): Promise<CategoryResolution> {
  const { categories, keys } = await loadCategories();
  if (typeof input.categoryId === "string" && input.categoryId) {
    const found = categories.find(category => category.id === input.categoryId);
    return found ? { kind: "matched", id: found.id, name: found.name } : { kind: "invalid" };
  }
  const name = typeof input.categoryName === "string" ? input.categoryName.trim().replace(/\s+/g, " ").slice(0, 60) : "";
  if (normalizeArabic(name).length < 2) return { kind: "invalid" };
  const match = matchCategory(name, keys);
  if (match?.exact) return { kind: "matched", id: match.id, name: match.name };
  if (match && input.confirmNew !== true) return { kind: "suggest", id: match.id, name: match.name };
  return { kind: "new", name };
}

export async function createCategory(name: string, actor: string) {
  const normalized = normalizeArabic(name);
  const [row] = await json<ExpenseCategory[]>("expense_categories?on_conflict=normalized", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify({ name, normalized, created_by: actor, active: true }),
  });
  return row;
}

/** Remember how someone spelled a category so the next time is an exact match. */
export async function rememberAlias(typed: string, categoryId: string) {
  const normalized = normalizeArabic(typed);
  if (!normalized) return;
  await supabaseRest("expense_category_aliases?on_conflict=normalized", {
    method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify({ normalized, label: typed.slice(0, 60), category_id: categoryId }),
  }).catch(() => undefined);
}

/** Files older uncategorised expenses whose title is exactly a known category or spelling. Safe to repeat. */
export async function fileExactMatches(lines: Array<{ voucher_id: string; title: string; category_id: string | null }>, actor: string) {
  const loose = lines.filter(line => !line.category_id);
  if (!loose.length) return 0;
  const { keys } = await loadCategories();
  const links = loose.map(line => ({ line, match: matchCategory(line.title, keys) }))
    .filter(item => item.match?.exact)
    .map(item => ({ voucher_id: item.line.voucher_id, category_id: item.match!.id, typed_text: item.line.title.slice(0, 60), assigned_by: actor }));
  if (!links.length) return 0;
  const unique = [...new Map(links.map(link => [link.voucher_id, link])).values()];
  await json("voucher_expense_categories?on_conflict=voucher_id", {
    method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify(unique),
  });
  return unique.length;
}
