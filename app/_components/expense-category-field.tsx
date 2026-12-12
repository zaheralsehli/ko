"use client";

import { useEffect, useMemo, useState } from "react";
import { normalizeArabic } from "@/lib/arabic-normalize";

type Category = { id: string; name: string };
export type CategoryChoice = { categoryId?: string; categoryName: string; confirmNewCategory?: boolean };

/**
 * Expense category picker: shows the club's categories as chips, filters while typing,
 * and asks "هل تقصد …؟" when what was typed looks like an existing category.
 */
export function ExpenseCategoryField({ value, onChange, suggestion }: {
  value: CategoryChoice; onChange: (value: CategoryChoice) => void; suggestion?: Category | null;
}) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/finance/categories", { signal: controller.signal })
      .then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.error); setCategories(data.categories); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error && reason.message ? reason.message : "تعذر تحميل التصنيفات."); });
    return () => controller.abort();
  }, []);
  const key = normalizeArabic(value.categoryName);
  const visible = useMemo(() => key
    ? categories.filter(category => normalizeArabic(category.name).includes(key) || key.includes(normalizeArabic(category.name)))
    : categories, [categories, key]);
  const selected = categories.find(category => category.id === value.categoryId);
  return <fieldset className="category-field">
    <legend>تصنيف المصروف</legend>
    <input list="ko-expense-categories" value={value.categoryName} placeholder="مثلاً: كهرباء، إيجار، ضيافة"
      onChange={event => {
        const name = event.target.value;
        const exact = categories.find(category => normalizeArabic(category.name) === normalizeArabic(name));
        onChange({ categoryName: name, categoryId: exact?.id });
      }} required aria-describedby="category-help" />
    <datalist id="ko-expense-categories">{categories.map(category => <option key={category.id} value={category.name} />)}</datalist>
    <div className="category-chips" role="list">{visible.slice(0, 14).map(category =>
      <button type="button" key={category.id} role="listitem" className={value.categoryId === category.id ? "chip active" : "chip"}
        onClick={() => onChange({ categoryId: category.id, categoryName: category.name })}>{category.name}</button>)}
    </div>
    {suggestion && value.categoryId !== suggestion.id && <div className="category-suggestion" role="alert">
      <span>هل تقصد <b>«{suggestion.name}»</b>؟</span>
      <button type="button" className="primary-button" onClick={() => onChange({ categoryId: suggestion.id, categoryName: suggestion.name })}>نعم، {suggestion.name}</button>
      <button type="button" className="secondary-button" onClick={() => onChange({ categoryName: value.categoryName, confirmNewCategory: true })}>لا، تصنيف جديد</button>
    </div>}
    <small id="category-help">{selected ? `سيُسجّل تحت «${selected.name}».` : value.confirmNewCategory ? "سيُنشأ تصنيف جديد بهذا الاسم." : error || "اختر من القائمة أو اكتب اسماً، والنظام يوحّد طريقة الكتابة."}</small>
  </fieldset>;
}
