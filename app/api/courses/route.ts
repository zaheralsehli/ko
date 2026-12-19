import { requireRole, staffFilter } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";
import { amount, audit, isUuid, text } from "@/lib/api-utils";
import { clubDate } from "@/lib/club-date";

export async function GET(request: Request) {
  const auth = await requireRole(request, ["admin", "coach", "customer"]); if (auth.response) return auth.response;
  try {
    const role = auth.session!.role;
    if (role === "coach" && !auth.session!.staffId) return Response.json({ courses: [], canManage: false, coaches: [] });
    const filter = role === "coach" ? staffFilter(auth.session!) : role === "customer" ? `&status=eq.${encodeURIComponent("نشط")}` : "";
    const fields = role === "customer" ? "id,name,category,level,monthly_price,capacity,status" : "*";
    const [coursesResponse, subscriptionsResponse, sessionsResponse] = await Promise.all([supabaseRest(`courses?select=${fields},staff(id,full_name,specialties)&order=created_at.desc${filter}`),role === "customer" ? Response.json([]) : supabaseRest("subscriptions?select=course_id,member_id,status,start_date,end_date,members!inner(id)&members.archived_at=is.null"),supabaseRest("course_sessions?select=course_id,day_of_week,start_time,end_time,room")]);
    if (!coursesResponse.ok || !subscriptionsResponse.ok || !sessionsResponse.ok) throw new Error();
    const [courses,subscriptions,sessions] = await Promise.all([coursesResponse.json(),subscriptionsResponse.json(),sessionsResponse.json()]) as [Array<Record<string,unknown>>,Array<{course_id:string;member_id:string;status:string;start_date:string;end_date:string}>,Array<{course_id:string;day_of_week:number;start_time:string;end_time:string;room:string|null}>];
    const today = clubDate();
    const coaches = role === "admin" ? await availableCoaches() : [];
    return Response.json({
      courses: courses.map(course => ({ ...course,
        enrolledCount: new Set(subscriptions.filter(s => s.course_id === course.id && s.status === "نشط" && s.start_date <= today && s.end_date >= today).map(s => s.member_id)).size,
        sessions: sessions.filter(s => s.course_id === course.id),
      })),
      canManage: role === "admin", coaches,
    });
  } catch { return Response.json({ error: "تعذر تحميل الدورات." }, { status: 503 }); }
}

async function availableCoaches() {
  const response = await supabaseRest(`staff?select=id,full_name&employment_status=eq.${encodeURIComponent("نشط")}&order=full_name.asc`);
  if (!response.ok) throw new Error();
  return response.json() as Promise<Array<{ id: string; full_name: string }>>;
}

export async function POST(request: Request) {
  const auth = await requireRole(request, ["admin"]);
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null);
  const name = text(body?.name, 160);
  const schedule = text(body?.schedule, 240);
  const coachId = text(body?.coach_id, 50);
  const capacity = amount(body?.capacity);
  const monthlyPrice = amount(body?.monthly_price, true);
  if (!name || !schedule || !isUuid(coachId) || capacity === null || monthlyPrice === null) {
    return Response.json({ error: "تحقق من اسم الدورة والجدول والكابتن والسعة والسعر." }, { status: 400 });
  }
  try {
    assertWriteAccess();
    if (!(await availableCoaches()).some(coach => coach.id === coachId)) {
      return Response.json({ error: "اختر كابتنًا نشطًا." }, { status: 400 });
    }
    const response = await supabaseRest("courses", {
      method: "POST", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ name, schedule, coach_id: coachId, capacity, monthly_price: monthlyPrice, status: "نشط" }),
    });
    if (!response.ok) throw new Error();
    const [course] = await response.json();
    await audit(auth.session?.id, "create_course", "courses", course.id);
    return Response.json({ course }, { status: 201 });
  } catch {
    return Response.json({ error: "تعذر إنشاء الدورة." }, { status: 503 });
  }
}
