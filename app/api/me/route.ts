import { clubDate } from "@/lib/club-date";
import { POSTED_VOUCHER_STATUSES } from "@/lib/finance-access";
import { getSessionProfile } from "@/lib/request-auth";
import { supabaseRest } from "@/lib/supabase-rest";
import { qrCode, qrSvg } from "@/lib/trainee-access";

async function rows<T>(path: string): Promise<T[]> {
  const response = await supabaseRest(path);
  if (!response.ok) throw new Error(path);
  return response.json();
}

// Everything a trainee sees about themselves, with their attendance QR.
export async function GET(request: Request) {
  const session = await getSessionProfile(request);
  if (!session) return Response.json({ error: "سجّل الدخول أولاً." }, { status: 401 });
  if (session.role !== "customer" || !session.memberId) return Response.json({ error: "هذه الصفحة للمتدربين." }, { status: 403 });
  const id = session.memberId;
  try {
    const [[member], subscriptions, attendance, vouchers, medals] = await Promise.all([
      rows<Record<string, unknown> & { qr_version: number }>(`members?archived_at=is.null&select=id,full_name,member_code,login_username,avatar_url,phone,birth_date,weight_kg,belt,sport,qr_version,resume_on,membership_status,staff:staff!members_assigned_coach_id_fkey(full_name)&id=eq.${id}&limit=1`),
      rows<{ start_date: string; end_date: string; status: string; amount: number; courses: { name: string; staff: { full_name: string } | null } | null }>(`subscriptions?select=start_date,end_date,status,amount,courses(name,staff:staff!courses_coach_id_fkey(full_name))&member_id=eq.${id}&status=neq.${encodeURIComponent("ملغى")}&order=end_date.desc&limit=12`),
      rows<{ attended_at: string; method: string; status: string; courses: { name: string } | null }>(`attendance?select=attended_at,method,status,courses(name)&member_id=eq.${id}&order=attended_at.desc&limit=40`),
      rows<{ id: string; voucher_number: string; occurred_at: string; amount: number; direction: string; title: string; payment_method: string | null }>(`financial_vouchers?select=id,voucher_number,occurred_at,amount,direction,title,payment_method&member_id=eq.${id}&status=in.(${POSTED_VOUCHER_STATUSES})&order=occurred_at.desc&limit=40`),
      rows<{ result: string }>(`championships?select=result&owner_type=eq.member&owner_id=eq.${id}`).catch(() => []),
    ]);
    if (!member) return Response.json({ error: "الملف غير موجود." }, { status: 404 });
    const today = clubDate();
    const current = subscriptions.find(s => s.status === "نشط" && s.start_date <= today && s.end_date >= today) ?? null;
    const daysLeft = current ? Math.round((Date.parse(current.end_date) - Date.parse(today)) / 86_400_000) : null;
    const month = today.slice(0, 7);
    const link = `${new URL(request.url).origin}/attend/${qrCode(id, member.qr_version)}`;
    return Response.json({
      member: { ...member, resume_on: String(member.resume_on || "") > today ? member.resume_on : null, qr_version: undefined },
      subscription: current ? { ...current, daysLeft } : null,
      lastSubscription: subscriptions[0] ?? null,
      attendance, attendedThisMonth: attendance.filter(a => a.attended_at.slice(0, 7) === month).length,
      payments: vouchers,
      medals: { gold: medals.filter(m => m.result === "gold").length, silver: medals.filter(m => m.result === "silver").length, bronze: medals.filter(m => m.result === "bronze").length },
      qr: qrSvg(link),
    });
  } catch (error) {
    console.error("me", error);
    return Response.json({ error: "تعذر تحميل بياناتك." }, { status: 503 });
  }
}
