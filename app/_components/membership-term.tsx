import { useState } from "react";
import { clubDate, nextCalendarDate } from "@/lib/club-date";
import { membershipQuote, terms } from "@/lib/membership-term";

export function MembershipTerm({ renewal, price }: { renewal: string | null; price: number }) {
  const [months, setMonths] = useState(1);
  const [customDate, setCustomDate] = useState<string | null>(null);
  const [override, setOverride] = useState<string | null>(null);
  const quote = membershipQuote(clubDate(), renewal, months, price);
  const custom = customDate !== null;
  const manual = override !== null && override !== quote.amount;
  return <>
    <label>مدة الاشتراك
      <select value={custom ? 0 : months} onChange={e => {
        const value = Number(e.target.value);
        if (!value) { setCustomDate(quote.endDate); return; }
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
    <label>المبلغ الإجمالي (ل.س جديدة)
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
  </>;
}
