import { phoneDigits, phoneVariants } from "@/lib/club-whatsapp.mjs";
import { clubDate, nextCalendarDate } from "@/lib/club-date";
import { issueTraineeAccount } from "@/lib/trainee-access";
import { audit, text } from "@/lib/api-utils";
import { requireRole, staffFilter, requireBilling, outsideDepartment } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";

export async function GET(request: Request) {
  const auth = await requireRole(request, ["admin", "coach"]); if (auth.response) return auth.response;
  const params = new URL(request.url).searchParams; const q = text(params.get("q")); const status = text(params.get("status"));
  try {
    const filters = ["select=id,member_code,full_name,phone,whatsapp,discount_percent,resume_on,membership_status,renewal_date,monthly_fee,assigned_coach_id,avatar_url,staff:staff!members_assigned_coach_id_fkey(full_name)", "order=created_at.desc", "limit=200"];
    if(status==="مؤرشف"&&!auth.session!.supervisor&&auth.session!.role!=="admin")return outsideDepartment();
    filters.push(status==="مؤرشف"?"archived_at=not.is.null":"archived_at=is.null");
    if (params.get("renewals")==="soon") {
      const today=clubDate();
      filters[1]="order=renewal_date.asc,id.asc";
      filters.push("renewal_date=gte."+today,"renewal_date=lte."+nextCalendarDate(nextCalendarDate(nextCalendarDate(today))),"membership_status=eq."+encodeURIComponent("نشط"));
    }
    if (q) filters.push(`or=(full_name.ilike.*${encodeURIComponent(q)}*,member_code.ilike.*${encodeURIComponent(q)}*,${phoneVariants(q).map(n => `phone.ilike.*${encodeURIComponent(n)}*`).join(",")})`);
    if (status === "مجمّد") filters.push("resume_on=gt."+clubDate());
    else if (status && status!=="مؤرشف") filters.push(`membership_status=eq.${encodeURIComponent(status)}`);
    if (auth.session?.role === "coach") filters.push(staffFilter(auth.session, "assigned_coach_id").slice(1));
    const [membersResponse, subscriptionsResponse] = await Promise.all([supabaseRest(`members?${filters.join("&")}`), supabaseRest(`subscriptions?select=member_id,course_id,end_date,status,amount,${auth.session!.staffScope ? "courses!inner" : "courses"}(id,name,monthly_price,coach_id)${staffFilter(auth.session!, "courses.coach_id")}`)]);
    if (!membersResponse.ok || !subscriptionsResponse.ok) throw new Error();
    const members = await membersResponse.json() as Array<Record<string, unknown>>;
    const subscriptions = await subscriptionsResponse.json() as Array<{ member_id: string; end_date: string; status: string; amount: number; courses: { id: string; name: string; monthly_price: number; coach_id:string } | null }>;
    const latest = new Map<string, typeof subscriptions[number]>(); subscriptions.filter(s => s.status === "نشط" || s.status === "بانتظار الدفع").sort((a,b) => b.end_date.localeCompare(a.end_date)).forEach(s => { if (!latest.has(s.member_id)) latest.set(s.member_id, s); });
    const supervisor = auth.session!.supervisor;
    let coaches = [];
    if (supervisor) {
      const roster = await supabaseRest(`staff?select=id,full_name&supervises=eq.false${staffFilter(auth.session!, "id")}&order=full_name.asc`);
      if (!roster.ok) throw new Error();
      coaches = await roster.json();
    }
    return Response.json({ supervisor, coaches, canManage: supervisor || auth.session?.role === "admin", members: members.filter(m => !((status === 'نشط' || params.get('renewals') === 'soon') && String(m.resume_on || '') > clubDate())).map(member => ({ ...member, membership_status:status==="مؤرشف"?status:String(member.resume_on || '') > clubDate() ? 'مجمّد' : member.membership_status, subscription: latest.get(String(member.id))?.courses?.coach_id === member.assigned_coach_id ? latest.get(String(member.id)) : null })) });
  } catch { return Response.json({ error: "تعذر تحميل المتدربين." }, { status: 503 }); }
}

export async function POST(request: Request) {
  const auth = await requireBilling(request); if (auth.response) return auth.response;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null; const fullName = text(body?.full_name); const phone = phoneDigits(text(body?.phone, 30));
  if (!fullName) return Response.json({ error: "اسم المتدرب مطلوب." }, { status: 400 });
  try {
    assertWriteAccess();
    const assigned = text(body?.assigned_coach_id,40) || null;
    const session = auth.session!;
    if (session.supervisor) {
      if (!assigned || !session.staffScope?.includes(assigned)) return outsideDepartment();
      const coach = await supabaseRest(`staff?select=id&id=eq.${assigned}&supervises=eq.false`);
      if (!coach.ok || !(await coach.json()).length) return outsideDepartment();
    }
    // Keep the same department boundary as the list, including for duplicate hints.
    const existing = async (field: "full_name" | "phone", value: string) => {
      const scope = staffFilter(session, "assigned_coach_id");
      const match = field === "phone" && /^[+0-9 ]+$/.test(value)
        ? "or=(" + phoneVariants(value).map(n => "phone.eq." + encodeURIComponent(n)).join(",") + ")"
        : `${field}=eq.${encodeURIComponent(value)}`;
      const matches = await supabaseRest(`members?select=id,full_name&${match}${scope}&order=id.asc&limit=1`, { cache: "no-store" });
      if (!matches.ok) throw new Error("Duplicate check failed");
      return (await matches.json())[0];
    };
    const duplicate = (phone && await existing("phone", phone)) || await existing("full_name", fullName);
    if (duplicate && body?.duplicateId !== duplicate.id) {
      return Response.json({ duplicate, error: "يوجد ملف بنفس الاسم أو الهاتف." }, { status: 409 });
    }
    const memberCode = `MEM-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const payload = { full_name: fullName, member_code: memberCode, phone: phone || null, whatsapp: phoneDigits(text(body?.whatsapp,30)) || phone || null, gender: session.supervisor ? (session.department === "women" ? "أنثى" : "ذكر") : text(body?.gender,20) || null, membership_status: "مبدئي", plan_name: "لم يحدد بعد", training_schedule: "يحدد لاحقاً", monthly_fee: 0, assigned_coach_id: assigned, goals: text(body?.goals,500) || null };
    const response = await supabaseRest("members", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(payload) }); if (!response.ok) throw new Error();
    const [member] = await response.json() as Array<{ id: string }>; await audit(auth.session?.id, "create_member", "members", member?.id, { memberCode });
    // Every new trainee gets a simple login (username + 6-digit PIN) for their QR and info.
    const account = member ? await issueTraineeAccount({ id: member.id, full_name: fullName, login_username: null }).catch(error => { console.error("members POST account", error); return null; }) : null;
    return Response.json({ member, account: account && { username: account.username, pin: account.pin } }, { status: 201 });
  } catch { return Response.json({ error: "تعذر إضافة المتدرب." }, { status: 503 }); }
}
