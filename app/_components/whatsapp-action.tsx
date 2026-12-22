import { whatsappLink } from "@/lib/club-whatsapp.mjs";

type Props = { phone?: string | null; name?: string; label?: string; className?: string; message?: string };

export function WhatsAppAction({ phone, name = "", label = "واتساب", className = "whatsapp-action", message }: Props) {
  const href = whatsappLink(phone, message ?? `مرحباً ${name}، معك فريق KO Fighters.`);
  if (!href) return <span className="whatsapp-unavailable">{phone?.trim() ? "تحقّق من الرقم" : "لا يوجد واتساب"}</span>;
  return <a className={className} href={href} target="_blank" rel="noreferrer" aria-label={`مراسلة ${name || "العميل"} عبر واتساب`}>◉ {label}</a>;
}
