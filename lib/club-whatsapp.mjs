export function phoneDigits(value) {
  return String(value ?? "").trim().replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) & 15));
}

// Existing member records may use either Arabic digit set.
export function phoneVariants(value) {
  const latin = phoneDigits(value);
  return [...new Set([String(value), latin, ...["٠١٢٣٤٥٦٧٨٩","۰۱۲۳۴۵۶۷۸۹"].map(
    digits => latin.replace(/[0-9]/g, digit => digits[Number(digit)])
  )])];
}

export function whatsappNumber(value) {
  let n = phoneDigits(value)
    .replace(/[\s()\-\u200e\u200f]/g, "");
  if (!/^\+?\d+$/.test(n)) return "";
  n = n.replace(/^(\+|00)/, "");
  if (/^0?9\d{8}$/.test(n)) n = "963" + n.slice(-9);
  if (n.startsWith("963")) return /^9639\d{8}$/.test(n) ? n : "";
  return /^[1-9]\d{7,14}$/.test(n) ? n : "";
}

export function whatsappLink(phone, message) {
  const number = whatsappNumber(phone);
  return number ? "https://wa.me/" + number + "?text=" + encodeURIComponent(message) : "";
}

const clean = value => String(value ?? "").replace(/[\r\n\u202a-\u202e]/g, " ").trim();
const amount = value => new Intl.NumberFormat("en-US", {maximumFractionDigits:2}).format(value) + " ل.س جديدة";

export function renewalMessage(member, today, expected) {
  const date = member.renewal_date;
  if (!date || date !== expected || member.resume_on > today ||
      !["نشط", "منتهي"].includes(member.membership_status)) return "";
  const when = date === today ? "اليوم " + date : date;
  return ["مرحباً " + clean(member.full_name) + "،", "معك فريق KO Fighters.",
    date < today ? "انتهى اشتراكك بتاريخ " + date + "." : "موعد تجديد اشتراكك " + when + ".",
    "للتجديد أو الاستفسار، ردّ على هالرسالة. منسعد باستمرارك معنا!"].join("\n");
}

export function receiptMessage(member, payment, invoice, day) {
  if (!payment || payment.member_id !== member.id || !payment.id ||
      payment.currency !== "SYP" || !(Number(payment.amount) > 0) ||
      Number(payment.refunded_amount ?? 0) !== 0 || !day) return "";
  if (payment.invoice_id && (!invoice || invoice.id !== payment.invoice_id ||
      invoice.member_id !== member.id || !["issued","paid"].includes(invoice.status))) return "";
  const lines = ["KO Fighters • إيصال دفع", "المتدرب/ة: " + clean(member.full_name),
    "مرجع الدفعة: " + (payment.invoice_number || payment.id), "تاريخ القبض: " + day,
    "المبلغ المقبوض: " + amount(payment.amount), "طريقة الدفع: " + clean(payment.method)];
  if (invoice) {
    lines.push("رقم الفاتورة: " + clean(invoice.invoice_number));
    if (Number(invoice.discount_amount) > 0) lines.push("خصم الفاتورة: " + amount(invoice.discount_amount));
    lines.push("صافي الفاتورة: " + amount(invoice.total));
    if (Number.isFinite(invoice.amountDue)) lines.push("المتبقي حالياً على الفاتورة: " + amount(invoice.amountDue));
  }
  return [...lines, "شكراً لك!"].join("\n");
}
