import { clubDate, clubMidnight, nextCalendarDate } from "@/lib/club-date";
import { personAccess } from "@/lib/person-access";
import { getSessionProfile, requireRole } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";
import { codeFromScan, parseQrCode } from "@/lib/trainee-access";

type Member = { resume_on: string | null; id: string; full_name: string; member_code: string | null; avatar_url: string | null; qr_version: number; membership_status: string; assigned_coach_id: string | null };

// Staff scan a trainee's QR at the door: records today's attendance and shows the subscription state.
export async function POST(request: Request) {
  // Supervisors are read-only elsewhere, but checking trainees in at the door is their job too.
  const session = await getSessionProfile(request);
  if (!session) return Response.json({ error: "سجّل الدخول أولاً." }, { status: 401 });
  if (session.role !== "admin" && session.role !== "coach") return Response.json({ error: "تسجيل الحضور للإدارة والكباتن." }, { status: 403 });
  const body = await request.json().catch(() => ({})) as { code?: unknown };
  const parsed = typeof body.code === "string" ? parseQrCode(codeFromScan(body.code)) : null;
  if (!parsed) return Response.json({ error: "الكود غير صالح. اطلب من المتدرب فتح الكود من حسابه." }, { status: 400 });
  try {
    assertWriteAccess();
    const read = await supabaseRest(`members?archived_at=is.null&select=id,full_name,member_code,avatar_url,qr_version,resume_on,membership_status,assigned_coach_id&id=eq.${parsed.memberId}&limit=1`);
    if (!read.ok) throw new Error("member read failed");
    const [member] = await read.json() as Member[];
    if (!member) return Response.json({ error: "المتدرب غير موجود." }, { status: 404 });
    if (member.qr_version !== parsed.version) return Response.json({ error: "هذا الكود قديم وتم إيقافه. افتح الكود الجديد من حساب المتدرب." }, { status: 410 });
    if (member.resume_on && member.resume_on > clubDate()) return Response.json({ error:"الاشتراك مجمّد حالياً." }, {status:409});
    const record = await supabaseRest("rpc/record_qr_attendance", { method: "POST", body: JSON.stringify({ p_member: member.id, p_actor: session.id }) });
    if (!record.ok) throw new Error(await record.text());
    const result = await record.json() as { already: boolean; attended_at: string };
    const today = clubDate();
    const subs = await supabaseRest(`subscriptions?select=start_date,end_date,status,courses(name)&member_id=eq.${member.id}&order=end_date.desc&limit=5`);
    const list = subs.ok ? await subs.json() as Array<{ start_date: string; end_date: string; status: string; courses: { name: string } | null }> : [];
    const active = list.find(s => s.status === "نشط" && s.start_date <= today && s.end_date >= today);
    const latest = active ?? list[0] ?? null;
    const daysLeft = active ? Math.round((Date.parse(active.end_date) - Date.parse(today)) / 86_400_000) : null;
    // Staff outside the trainee's group still check them in, but see no photo link.
    const scope = await personAccess(request, "member", member.id);
    return Response.json({
      already: result.already, attendedAt: result.attended_at,
      member: { id: member.id, name: member.full_name, code: member.member_code, avatar: scope.access ? member.avatar_url : null, inScope: !!scope.access },
      subscription: latest ? { course: latest.courses?.name ?? null, end: latest.end_date, active: !!active, daysLeft } : null,
      state: !latest ? "none" : !active ? "expired" : daysLeft !== null && daysLeft <= 5 ? "ending" : "active",
    }, { status: result.already ? 200 : 201 });
  } catch (error) {
    console.error("attendance/checkin", error);
    return Response.json({ error: "تعذر تسجيل الحضور." }, { status: 503 });
  }
}

// Today's QR check-ins that this person may see.
export async function GET(request: Request) {
  const auth = await requireRole(request, ["admin", "coach"]);
  if (auth.response) return auth.response;
  const session = auth.session!;
  const day = clubDate();
  const from = clubMidnight(day);
  const to = clubMidnight(nextCalendarDate(day));
  const scope = session.staffScope ? `&members.assigned_coach_id=in.(${session.staffScope.join(",")})` : "";
  try {
    const response = await supabaseRest(`attendance?select=attended_at,members!inner(id,full_name,member_code,assigned_coach_id),courses(name)&method=eq.qr&attended_at=gte.${from}&attended_at=lt.${to}${scope}&order=attended_at.desc&limit=300`);
    if (!response.ok) throw new Error(await response.text());
    const rows = await response.json() as Array<{ attended_at: string; members: { id: string; full_name: string; member_code: string | null }; courses: { name: string } | null }>;
    return Response.json({ day, count: rows.length, checkins: rows.map(row => ({ at: row.attended_at, id: row.members.id, name: row.members.full_name, code: row.members.member_code, course: row.courses?.name ?? null })) });
  } catch (error) {
    console.error("attendance/checkin GET", error);
    return Response.json({ error: "تعذر تحميل حضور اليوم." }, { status: 503 });
  }
}
