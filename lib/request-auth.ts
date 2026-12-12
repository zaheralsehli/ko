import { currentUser } from "./supabase-auth";
import { supabaseRest } from "./supabase-rest";

export type AppRole = "admin" | "coach" | "investor" | "customer";
export type SessionProfile = { id: string; email: string; fullName: string; role: AppRole; staffId: string | null; memberId: string | null;
  supervisor: boolean;
  department: string | null;
  staffScope: string[] | null;
};

export function staffFilter(session: SessionProfile, column = "coach_id") {
  return session.staffScope ? `&${column}=in.(${session.staffScope.join(",")})` : "";
}

export function canSeeStaff(session: SessionProfile, id: unknown) {
  return session.staffScope === null || (typeof id === "string" && session.staffScope.includes(id));
}

function accessToken(request: Request) {
  const raw = request.headers.get("cookie")?.match(/(?:^|;\s*)nadiak_access_token=([^;]+)/)?.[1];
  return raw ? decodeURIComponent(raw) : null;
}

export async function getSessionProfile(request: Request): Promise<SessionProfile | null> {
  try {
    const token = accessToken(request);
    if (!token) return null;
    const userResponse = await currentUser(token);
    if (!userResponse.ok) return null;
    const user = await userResponse.json() as { id: string; email?: string };
    const profileResponse = await supabaseRest(`profiles?select=id,full_name,role,staff_id,member_id,active&id=eq.${user.id}&limit=1`);
    if (!profileResponse.ok) return null;
    const [profile] = await profileResponse.json() as Array<{ id: string; full_name: string; role: AppRole; staff_id: string | null; member_id: string | null; active: boolean }>;
    if (!profile?.active || !["admin", "coach", "investor", "customer"].includes(profile.role)) return null;
    let staffScope: string[] | null = null;
    let supervisor = false;
    let department: string | null = null;
    if (profile.role === "coach") {
      if (!profile.staff_id) return null;
      const result = await supabaseRest(`staff?select=id,department,supervises&employment_status=eq.${encodeURIComponent("نشط")}`);
      if (!result.ok) return null;
      const staff = await result.json() as Array<{ id: string; department: string | null; supervises: boolean }>;
      const own = staff.find(person => person.id === profile.staff_id);
      if (!own) return null;
      supervisor = own.supervises;
      department = own.department;
      staffScope = [own.id];
      if (supervisor) {
        if (!own.department) return null;
        staffScope = staff.filter(person => person.department === own.department).map(person => person.id);
      }
    }
    return { department, supervisor, staffScope, id: profile.id, email: user.email ?? "", fullName: profile.full_name, role: profile.role, staffId: profile.staff_id, memberId: profile.member_id };
  } catch { return null; }
}

export async function requireRole(request: Request, allowed: AppRole[]) {
  const session = await getSessionProfile(request);
  if (!session) return { session: null, response: Response.json({ error: "سجّل الدخول أولاً." }, { status: 401 }) };
  const investorRead = request.method === "GET" && session.role === "investor" && allowed.includes("admin");
  if (!investorRead && (!allowed.includes(session.role) || (session.supervisor && request.method !== "GET"))) return { session: null, response: Response.json({ error: "لا تملك صلاحية لهذه العملية." }, { status: 403 }) };
  return { session, response: null };
}

export async function requireBilling(request: Request) {
  const session = await getSessionProfile(request);
  if (!session) return { response: Response.json({error:"سجّل الدخول أولاً."}, {status:401}) };
  if (session.role !== "admin" && !session.supervisor) return { response: outsideDepartment() };
  return { session, response: null };
}

export function outsideDepartment() {
  return Response.json({error:"ليست لديك صلاحية لهذه العملية."}, {status:403});
}

export async function checkBillingTarget(session: SessionProfile, memberId: string,
  target: "courses" | "invoices" | "payments", id: string) {
  if (!session.supervisor) return null;
  const member = await supabaseRest(`members?select=assigned_coach_id&id=eq.${memberId}${staffFilter(session, "assigned_coach_id")}`);
  if (!member.ok) throw new Error("Cannot verify member");
  const [row] = await member.json();
  if (!row) return outsideDepartment();
  const query = target === "courses"
    ? `courses?select=id&id=eq.${id}&coach_id=eq.${row.assigned_coach_id}`
    : `${target}?select=id,courses!inner(coach_id)&id=eq.${id}&member_id=eq.${memberId}${staffFilter(session,"courses.coach_id")}`;
  const record = await supabaseRest(query);
  if (!record.ok) throw new Error("Cannot verify department");
  return (await record.json()).length ? null : outsideDepartment();
}
