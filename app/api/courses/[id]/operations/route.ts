import { audit, isUuid, text } from "@/lib/api-utils";
import { clubDate, isCalendarDate } from "@/lib/club-date";
import { requireRole } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, ["admin", "coach"]);
  if (auth.response) return auth.response;
  const { id } = await params;
  if (!isUuid(id)) return Response.json({ error: "معرّف الدورة غير صالح." }, { status: 400 });
  const body = await request.json().catch(() => null);
  const actor = auth.session!;

  try {
    assertWriteAccess();
    if (body?.operation === "attendance") {
      const date = text(body.date, 10);
      const status = text(body.status, 30);
      if (!isUuid(body.memberId) || !isUuid(body.sessionId) || !isCalendarDate(date) || date > clubDate()
        || !["حاضر", "غائب", "معتذر", "متأخر"].includes(status)) {
        return Response.json({ error: "بيانات الحضور غير صالحة." }, { status: 400 });
      }
      if (actor.role === "coach") {
        const assigned = await supabaseRest(`members?archived_at=is.null&select=id&id=eq.${body.memberId}&assigned_coach_id=eq.${actor.staffId}`);
        if (!assigned.ok || !(await assigned.json()).length) return Response.json({ error: "المتدرب غير مخصص لك." }, { status: 403 });
      }
      const response = await supabaseRest("rpc/record_course_attendance", {
        method: "POST", body: JSON.stringify({
          p_course: id, p_session: body.sessionId, p_member: body.memberId, p_date: date, p_status: status, p_actor: actor.id,
        }),
      });
      const result = await response.json();
      if (response.ok) return Response.json({ attendanceId: result });
      if (result.message === "Course access denied") return Response.json({ error: "لا تملك صلاحية هذه الدورة." }, { status: 403 });
      if (result.message === "Membership frozen") return Response.json({error:"الاشتراك مجمّد."},{status:409});
      if (result.message === "Invalid attendance") return Response.json({ error: "اختَر تاريخ الحصة الصحيح ومتدربًا باشتراك نشط في ذلك التاريخ." }, { status: 400 });
      throw new Error();
    }
    if (body?.operation !== "session") return Response.json({ error: "العملية غير موجودة." }, { status: 400 });
    const day = Number(body.day);
    const starts = text(body.starts, 5);
    const ends = text(body.ends, 5);
    if (body.day === "" || !Number.isInteger(day) || day < 0 || day > 6
      || ![starts, ends].every(value => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) || ends <= starts) {
      return Response.json({ error: "اختر يومًا ووقت بداية ونهاية صالحين." }, { status: 400 });
    }
    const courses = await supabaseRest(`courses?select=id,coach_id&id=eq.${id}&limit=1`);
    if (!courses.ok) throw new Error();
    const [course] = await courses.json();
    if (!course) return Response.json({ error: "الدورة غير موجودة." }, { status: 404 });
    if (actor.role === "coach" && (!actor.staffId || actor.staffId !== course.coach_id)) {
      return Response.json({ error: "لا تملك صلاحية هذه الدورة." }, { status: 403 });
    }
    const response = await supabaseRest("course_sessions", {
      method: "POST", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ course_id: id, coach_id: course.coach_id, day_of_week: day, start_time: starts, end_time: ends, room: text(body.room, 100) || null }),
    });
    if (!response.ok) throw new Error();
    const [session] = await response.json();
    await audit(actor.id, "create_course_session", "course_sessions", session.id);
    return Response.json({ session }, { status: 201 });
  } catch {
    return Response.json({ error: "تعذر حفظ بيانات الدورة." }, { status: 503 });
  }
}
