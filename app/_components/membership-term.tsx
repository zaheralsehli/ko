import { useState } from "react";
import { clubDate, nextCalendarDate } from "@/lib/club-date";
import { membershipQuote, terms } from "@/lib/membership-term";

export function MembershipTerm({ renewal, price }: { renewal: string | null; price: number }) {
  const [months, setMonths] = useState(1);
  const [customDate, setCustomDate] = useState<string | null>(null);
  const [override, setOverride] = useState<string | null>(null);
  const [discount, setDiscount] = useState("");
  const quote = membershipQuote(clubDate(), renewal, months, price);
  const custom = customDate !== null;
  const manual = override !== null && override !== quote.amount;
  const gross = Math.round(Number(override ?? quote.amount) * 100);
  const net = gross - Math.round(Number(discount) * 100);
  const reduction = Math.max(custom ? 0 : Math.round(Number(quote.amount) * 100), gross) - net;
  return <>
    <input type="hidden" name="months" value={custom ? 0 : months} />
    <label>مدة الاشتراك
      <select value={custom ? 0 : months} onChange={e => {
        const value = Number(e.target.value);
        if (!value) { setCustomDate(quote.endDate); return; }
        setDiscount("");
        setMonths(value);
        setCustomDate(null);
        setOverride(null);
      }}>
        {terms.map(([n, label]) => <option key={n} value={n}>{label}</option>)}
        <option value={0}>تاريخ مخصّص</option>
      </select>
    </label>
    <label>تاريخ الانتهاء
      <input name="endDate" type="date" required min={nextCalendarDate(quote.base)}
        value={customDate ?? quote.endDate}
        onChange={e => setCustomDate(e.target.value)} />
    </label>
    <label>المبلغ قبل الخصم (ل.س جديدة)
      <input name="amount" type="number" required min="0.01" max="999999999999" step="0.01"
        inputMode="decimal" placeholder="أدخل الإجمالي" value={override ?? quote.amount}
        onChange={e => setOverride(e.target.value)} />
    </label>
    <div className="term-summary" aria-live="polite">
      <span>احتساب المدة من <bdi>{quote.base}</bdi></span>
      {!quote.amount ? <strong>سعر الشهر غير محدّد. أدخل إجمالي المدة يدوياً.</strong>
        : custom ? <strong>تاريخ مخصّص. راجع المبلغ يدوياً.</strong>
        : <span>سعر الشهر × المدة <bdi dir="ltr">{price} × {months} = {quote.amount}</bdi> ل.س</span>}
      {manual && quote.amount && !custom && <button type="button" className="text-button" onClick={() => setOverride(null)}>المبلغ معدّل · استعادة الإجمالي المحسوب</button>}
    </div>
    <label>خصم إضافي بالليرة (اختياري)
      <input type="number" name="discount" inputMode="decimal" min="0" step="0.01"
        max={Math.max(0, gross - 1) / 100} placeholder="0" value={discount} onChange={e => setDiscount(e.target.value)} />
    </label>
    {reduction > 0 && <label>سبب الخصم أو تخفيض السعر
      <input name="discountReason" required maxLength={300} pattern=".*[^ ].*" />
    </label>}
    <div className="term-summary" aria-live="polite">
      {reduction > 0 && <span>مجموع الخصم بما فيه تخفيض السعر اليدوي {reduction / 100} ل.س</span>}
      <strong>{net > 0 ? `الصافي المستحق ${net / 100} ل.س جديدة` : "يجب أن يكون الصافي أكبر من صفر."}</strong>
    </div>
  </>;
}
