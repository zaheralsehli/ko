import { useState } from "react";
import { clubDate, isCalendarDate, nextCalendarDate } from "@/lib/club-date";
import { membershipQuote, terms } from "@/lib/membership-term";

export function MembershipTerm({ renewal, price, initial=0, children }: { initial?:number; children?:React.ReactNode; renewal: string | null; price: number }) {
  const [payment,setPayment]=useState("yes");
  const [months, setMonths] = useState(1);
  const [customDate, setCustomDate] = useState<string | null>(null);
  const [override, setOverride] = useState<string | null>(null);
  const [percent,setPercent] = useState(true);
  const [discount, setDiscount] = useState(initial ? String(initial) : "");
  const [start,setStart]=useState(()=>membershipQuote(clubDate(),renewal,1,price).base);
  const quote = membershipQuote(isCalendarDate(start)&&start<"9999-01-01"?start:clubDate(),null,months,price);
  const custom = customDate !== null;
  const manual = override !== null && override !== quote.amount;
  const gross = Math.round(Number(override ?? quote.amount) * 100);
  const units = Math.round(Number(discount)*100);
  const cut = percent ? Math.round(gross*units/10000) : units;
  const net = gross - cut;
  const free = gross > 0 && net === 0 && (!percent || units === 10000);
  const reduction = Math.max(custom ? 0 : Math.round(Number(quote.amount) * 100), gross) - net;
  return <>
    <input type="hidden" name="months" value={custom ? 0 : months} />
    <label>بداية الاشتراك<input name="startDate" type="date" required max="9998-12-31" value={start} onChange={e=>setStart(e.target.value)}/></label>
    {start<clubDate() && !free && payment==="yes" && <p className="wide">القبض يُسجَّل اليوم. إذا كانت الدفعة محسوبة من قبل اختر «مدفوع سابقاً».</p>}
    <label>مدة الاشتراك
      <select value={custom ? 0 : months} onChange={e => {
        const value = Number(e.target.value);
        if (!value) { setCustomDate(quote.endDate); return; }
        if (!percent) setDiscount("");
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
    <label>نوع الخصم
      <select value={percent ? "percent":"amount"} onChange={e=>{setPercent(e.target.value==="percent");setDiscount("");}}>
        <option value="percent">نسبة مئوية</option><option value="amount">مبلغ بالليرة الجديدة</option>
      </select>
    </label>
    <label>{percent?"نسبة الخصم ٪":"مبلغ الخصم"}
      <input type="number" inputMode="decimal" min="0" step="0.01" max={percent?100:gross/100}
        placeholder="0" value={discount} onChange={e=>setDiscount(e.target.value)} />
    </label>
    <input type="hidden" name="discount" value={cut/100} />
    {percent && <>
      <input type="hidden" name="percent" value={Number(discount)} />
      <label className="check-field"><input type="checkbox" name="remember" />حفظ النسبة للتجديدات القادمة (صفر لإلغائها)</label>
    </>}
    {initial>0 && <small>النسبة المحفوظة للمتدرب {initial}٪</small>}
    {reduction > 0 && <label>سبب الخصم أو تخفيض السعر
      <input name="discountReason" required maxLength={300} pattern=".*[^ ].*" />
    </label>}
    <div className="term-summary" aria-live="polite">
      {reduction > 0 && <span>مجموع الخصم بما فيه تخفيض السعر اليدوي {reduction / 100} ل.س</span>}
      <strong>{net > 0 ? `صافي الاشتراك ${net / 100} ل.س جديدة` : free ? "إعفاء كامل · اشتراك نشط بلا قبض أو عمولة" : "تحقّق من المبلغ والخصم."}</strong>
    </div>
    {!free && <>
      <label>حالة الدفع<select name="paid" value={payment} onChange={e=>setPayment(e.target.value)}>
        <option value="yes">مدفوع الآن</option>
        <option value="previous">مدفوع سابقاً</option>
        <option value="no">فاتورة بانتظار الدفع</option>
      </select></label>
      {payment==="yes" && children}
      {payment==="previous" && <div className="term-summary wide">
        <strong>يُفعّل الاشتراك وتُسجّل الفاتورة مسدّدة دون قبض أو إيراد أو عمولة جديدة.</strong>
        <label className="check-field"><input type="checkbox" required/>أؤكد أن مبلغ {net/100} ل.س جديدة محسوب مسبقاً</label>
      </div>}
    </>}
  </>;
}
