import {staffMonth} from "@/lib/staff-month";
import { requireRole, canSeeStaff } from "@/lib/request-auth";
import { supabaseRest } from "@/lib/supabase-rest";

export async function GET(request: Request) {
  const auth = await requireRole(request, ["admin", "coach"]); if (auth.response) return auth.response;
  try {
    const [staffResponse, coursesResponse, membersResponse, statement] = await Promise.all([supabaseRest("staff?select=*&order=full_name.asc"), supabaseRest("courses?select=id,coach_id,name,status"), supabaseRest("members?archived_at=is.null&select=id,assigned_coach_id&membership_status=eq.%D9%86%D8%B4%D8%B7"), staffMonth(auth.session!.id,new URL(request.url).searchParams.get("month")??undefined)]);
    if (!staffResponse.ok || !coursesResponse.ok || !membersResponse.ok) throw new Error();
    const [staff,courses,members] = await Promise.all([staffResponse.json(),coursesResponse.json(),membersResponse.json()]) as [Array<Record<string,unknown>>,Array<{coach_id:string|null}>,Array<{assigned_coach_id:string|null}>];
    const visible = auth.session?.role === "coach" ? staff.filter(row => canSeeStaff(auth.session!, row.id)) : staff;
    return Response.json({ cash:statement.cash,canManage: auth.session!.role === "admin", coaches: visible.map(coach => ({ ...coach, activeCourses: courses.filter(c => c.coach_id === coach.id).length, traineeCount: members.filter(m => m.assigned_coach_id === coach.id).length, sheet:statement.rows[String(coach.id)]??null })) });
  } catch { return Response.json({ error: "تعذر تحميل الكباتن." }, { status: 503 }); }
}
