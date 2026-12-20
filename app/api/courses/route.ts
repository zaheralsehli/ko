import { requireRole, staffFilter, requireBilling, outsideDepartment } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";
import { amount, isUuid, text } from "@/lib/api-utils";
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
    const canCreate=role==="admin"||auth.session!.supervisor;
    const coaches=canCreate?await availableCoaches(staffFilter(auth.session!,"id")):[];
    return Response.json({
      courses: courses.map(course => ({ ...course,
        enrolledCount: new Set(subscriptions.filter(s => s.course_id === course.id && s.status === "نشط" && s.start_date <= today && s.end_date >= today).map(s => s.member_id)).size,
        sessions: sessions.filter(s => s.course_id === course.id),
      })),
      canManage: role === "admin", canCreate, coaches,
    });
  } catch { return Response.json({ error: "تعذر تحميل الدورات." }, { status: 503 }); }
}

async function availableCoaches(scope:string) {
  const response = await supabaseRest(`staff?select=id,full_name${scope}&supervises=eq.false&employment_status=eq.${encodeURIComponent("نشط")}&order=full_name.asc`);
  if (!response.ok) throw new Error();
  return response.json() as Promise<Array<{ id: string; full_name: string }>>;
}

export async function POST(request: Request) {
  const auth = await requireBilling(request);
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null);
  const name = text(body?.name, 160);
  const labels=["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"];
  const days:number[]=Array.isArray(body?.days)?Array.from(new Set<number>(body.days.map(Number))):[];
  const start=text(body?.start,10),end=text(body?.end,10);
  if(!days.length||days.some(d=>!Number.isInteger(d)||d<0||d>6)||![start,end].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t))||start>=end)
    return Response.json({error:"اختر أيام التدريب وبداية الحصة ونهايتها."},{status:400});
  const schedule=days.map(d=>labels[d]).join("، ")+" · "+start+" – "+end;
  const coachId = text(body?.coach_id, 50);
  const capacity = amount(body?.capacity);
  const monthlyPrice = amount(body?.monthly_price, true);
  if (!name || !schedule || !isUuid(coachId) || capacity === null || monthlyPrice === null) {
    return Response.json({ error: "تحقق من اسم الدورة والجدول والكابتن والسعة والسعر." }, { status: 400 });
  }
  try {
    assertWriteAccess();
    if(!(await availableCoaches(staffFilter(auth.session!,"id"))).some(c=>c.id===coachId))return outsideDepartment();
    const response=await supabaseRest("rpc/ko_add_course",{method:"POST",body:JSON.stringify({
      p_actor:auth.session!.id,p_coach:coachId,p_name:name,p_schedule:schedule,p_capacity:capacity,p_price:monthlyPrice,
      p_days:days,p_start:start,p_end:end
    })});
    const course=await response.json();
    if(!response.ok){
      if(course.message==="Denied")return outsideDepartment();
      if(course.message==="Overlap")return Response.json({error:"لدى الكابتن حصة بهذا الوقت. اختر موعداً آخر."},{status:409});
      throw Error();
    }
    return Response.json({ course }, { status: 201 });
  } catch {
    return Response.json({ error: "تعذر إنشاء الدورة." }, { status: 503 });
  }
}
