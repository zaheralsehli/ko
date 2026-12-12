import assert from "node:assert/strict";
import test from "node:test";
import { matchCategory, normalizeArabic } from "../lib/arabic-normalize.ts";

const k = normalizeArabic;
const categories = [
  { id: "power", name: "كهرباء", keys: [k("كهرباء"), k("امبيرات")] },
  { id: "water", name: "مياه", keys: [k("مياه"), k("مية"), k("ماء")] },
  { id: "tea", name: "شاي وقهوة وضيافة", keys: [k("شاي وقهوة وضيافة"), k("شاي"), k("قهوة"), k("ضيافة")] },
  { id: "rent", name: "إيجار", keys: [k("إيجار"), k("اجار")] },
];

test("spelling variants of the same expense reduce to one key", () => {
  assert.equal(k("كهرباء"), k("كهربا"));
  assert.equal(k("الكهرباء"), k("كهرباء"));
  assert.equal(k("كهربااء"), k("كهرباء"));
  assert.equal(k("إيجار"), k("ايجار"));
  assert.equal(k("ضيافة"), k("ضيافه"));
  assert.equal(k("  شاي  "), k("شاي"));
});

test("typed names find the right category", () => {
  assert.deepEqual(matchCategory("كهربا", categories), { id: "power", name: "كهرباء", exact: true });
  assert.equal(matchCategory("الكهربا", categories)?.id, "power");
  assert.equal(matchCategory("مية", categories)?.id, "water");
  assert.equal(matchCategory("قهوه", categories)?.id, "tea");
  assert.equal(matchCategory("ايجار الصالة", categories), null);
});

test("a near miss is only a suggestion", () => {
  const typo = matchCategory("ضيافت", categories);
  assert.equal(typo?.id, "tea");
  assert.equal(typo?.exact, false);
  assert.equal(matchCategory("رواتب", categories), null);
});
