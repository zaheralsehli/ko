import { isUuid } from "./api-utils";
import { canSeeStaff, getSessionProfile, type SessionProfile } from "./request-auth";
import { supabaseRest } from "./supabase-rest";

export type OwnerType = "member" | "staff";
export type PersonAccess = { session: SessionProfile; type: OwnerType; id: string; canEdit: boolean; canSeeFinance: boolean; person: Record<string, unknown> };

const memberFields = "id,full_name,member_code,phone,gender,birth_date,join_date,avatar_url,height_cm,weight_kg,weight_class,belt,sport,bio,assigned_coach_id,membership_status";
const staffFields = "id,full_name,staff_code,job_title,phone,gender,birth_date,hire_date,avatar_url,height_cm,weight_kg,weight_class,belt,sport,bio,department,supervises,employment_status";

export function ownerType(value: string): OwnerType | null {
  return value === "member" || value === "members" ? "member" : value === "staff" || value === "coach" || value === "coaches" ? "staff" : null;
}

/**
 * Who may see and change a person's archive:
 * admin edits all · investor reads all · supervisor edits people of their section ·
 * coach edits own trainees and their own profile · a member reads their own profile.
 * Finance is hidden from plain coaches looking at trainees.
 */
export async function personAccess(request: Request, rawType: string, id: string):
  Promise<{ access: PersonAccess; response?: undefined } | { access?: undefined; response: Response }> {
  const type = ownerType(rawType);
  if (!type || !isUuid(id)) return { response: Response.json({ error: "الملف غير موجود." }, { status: 404 }) };
  const session = await getSessionProfile(request);
  if (!session) return { response: Response.json({ error: "سجّل الدخول أولاً." }, { status: 401 }) };
  const read = await supabaseRest(type === "member" ? `members?select=${memberFields}&id=eq.${id}&limit=1` : `staff?select=${staffFields}&id=eq.${id}&limit=1`);
  if (!read.ok) return { response: Response.json({ error: "تعذر تحميل الملف." }, { status: 503 }) };
  const [person] = await read.json() as Array<Record<string, unknown>>;
  if (!person) return { response: Response.json({ error: "الملف غير موجود." }, { status: 404 }) };
  let view = false, edit = false, finance = false;
  if (session.role === "admin") view = edit = finance = true;
  else if (session.role === "investor") view = finance = true;
  else if (session.role === "customer") view = finance = type === "member" && session.memberId === id;
  else if (session.role === "coach") {
    const subject = type === "member" ? person.assigned_coach_id : id;
    if (canSeeStaff(session, subject) || (type === "member" && await trainsInCourses(session, id))) {
      view = edit = true;
      finance = session.supervisor || (type === "staff" && session.staffId === id);
    }
  }
  if (!view) return { response: Response.json({ error: "لا تملك صلاحية هذا الملف." }, { status: 403 }) };
  return { access: { session, type, id, canEdit: edit, canSeeFinance: finance, person } };
}

/** A coach also covers trainees subscribed to the courses they teach. */
export async function trainsInCourses(session: SessionProfile, memberId: string) {
  if (session.role !== "coach" || !session.staffScope?.length) return false;
  const response = await supabaseRest(`subscriptions?select=id,courses!inner(coach_id)&member_id=eq.${memberId}&courses.coach_id=in.(${session.staffScope.join(",")})&limit=1`);
  return response.ok && (await response.json()).length > 0;
}

export function denied() {
  return Response.json({ error: "لا تملك صلاحية التعديل على هذا الملف." }, { status: 403 });
}
