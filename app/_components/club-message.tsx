"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { clubDate } from "@/lib/club-date";
import { receiptMessage, renewalMessage, whatsappLink, whatsappNumber } from "@/lib/club-whatsapp.mjs";

type Props = { memberId: string } & ({ paymentId: string } | { renewal: string });

export function ClubMessage(props: Props) {
  const [dialog, setDialog] = useState<{phone:string; text:string} | null>(null);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState("");
  const receipt = "paymentId" in props;
  const label = receipt ? "إيصال واتساب" : "تذكير التجديد";
  async function prepare() {
    setHint("");
    setBusy(true);
    try {
      const response = await fetch("/api/members/" + props.memberId, {cache:"no-store"});
      if (!response.ok) throw new Error();
      const data = await response.json();
      const m = data.member;
      if (!data.canManageBilling || m.id !== props.memberId) throw new Error();
      const phone = whatsappNumber(m.whatsapp?.trim() || m.phone);
      const p = receipt && data.payments.find((row:{id:string}) => row.id === props.paymentId);
      const bill = p && data.invoices.find((row:{id:string}) => row.id === p.invoice_id);
      const text = receipt
        ? receiptMessage(m, p, bill, p?.paid_at && clubDate(new Date(p.paid_at)))
        : renewalMessage(m, clubDate(), props.renewal);
      if (!text) {
        setHint(receipt ? "راجع الدفعة والفاتورة. لا يصدر إيصال لدفعة مستردة أو ملغاة." : "تغيّر الموعد أو حالة الاشتراك. حدّث القائمة.");
        return;
      }
      setDialog({phone,text});
    } catch { setHint("تعذر التحقق من بيانات المتدرب. حاول مجدداً."); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" className="whatsapp-action" disabled={busy} onClick={prepare}>{busy ? "جارٍ التحقق…" : label}</button>
    {!dialog && hint && <small role="status">{hint}</small>}
    {dialog && createPortal(<dialog className="modal" aria-label={label} dir="rtl"
      style={{margin:"auto",border:0,maxHeight:"90dvh",overflow:"auto",color:"var(--ko-text)"}}
      ref={el => { if (el && !el.open) el.showModal(); }} onCancel={()=>setDialog(null)}>
      <button type="button" className="modal-close" aria-label="إغلاق" onClick={()=>{setHint("");setDialog(null)}}>×</button>
      <h2>{label}</h2>
      {dialog.phone ? <p>إلى <bdi dir="ltr">+{dialog.phone}</bdi></p> : <p>رقم واتساب مفقود أو غير صالح. يمكنك نسخ النص.</p>}
      <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",lineHeight:1.9}}>{dialog.text}</p>
      <p>راجع المستلم ثم اضغط إرسال داخل واتساب.</p>
      <div className="member-row-actions">
        {dialog.phone && <a className="primary-button" target="_blank" rel="noreferrer" href={whatsappLink(dialog.phone,dialog.text)}>فتح واتساب</a>}
        <button type="button" className="secondary-button" onClick={async()=>{
          try { await navigator.clipboard.writeText(dialog.text); setHint("تم نسخ النص"); }
          catch { setHint("حدّد النص وانسخه يدوياً."); }
        }}>نسخ النص</button>
      </div>
      <small role="status">{hint}</small>
    </dialog>,document.body)}
  </>;
}
