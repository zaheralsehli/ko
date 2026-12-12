/**
 * Arabic text normalisation used to match expense categories typed in different ways.
 * "الكهرباء" / "كهرباء" / "كهربا" / "كهربااء" all reduce to the same key.
 * The database stores these keys (expense_categories.normalized); they are computed only here.
 */
export function normalizeArabic(value: string): string {
  let s = (value ?? "").toLowerCase().normalize("NFKC");
  s = s.replace(/[ً-ٰٟۖ-ۭـ]/g, ""); // diacritics + tatweel
  s = s.replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/ء/g, "");
  s = s.replace(/[^\p{L}\p{N}\s]/gu, " ");
  s = s.split(/\s+/).filter(Boolean).map(word => {
    let w = word.replace(/(\p{L})\1+/gu, "$1"); // repeated letters
    if (w.length > 4 && w.startsWith("وال")) w = w.slice(3);
    else if (w.length > 3 && w.startsWith("ال")) w = w.slice(2);
    if (w.length > 3 && w.endsWith("ا")) w = w.slice(0, -1); // كهربا → كهرب ، كهرباء → كهربا → كهرب
    return w;
  }).join(" ");
  return s.replace(/\s+/g, "").trim();
}

export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

export type CategoryKey = { id: string; name: string; keys: string[] };

/** Best existing category for a typed name, or null when nothing is close enough. */
export function matchCategory(input: string, categories: CategoryKey[]): { id: string; name: string; exact: boolean } | null {
  const key = normalizeArabic(input);
  if (!key) return null;
  let best: { id: string; name: string; distance: number } | null = null;
  for (const category of categories) {
    for (const candidate of category.keys) {
      if (candidate === key) return { id: category.id, name: category.name, exact: true };
      const distance = editDistance(candidate, key);
      const allowed = Math.min(candidate.length, key.length) >= 6 ? 2 : Math.min(candidate.length, key.length) >= 3 ? 1 : 0;
      if (distance <= allowed && (!best || distance < best.distance)) best = { id: category.id, name: category.name, distance };
    }
  }
  return best ? { id: best.id, name: best.name, exact: false } : null;
}
