import { audit } from "@/lib/api-utils";
import { requireRole } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";
import { issueTraineeAccount } from "@/lib/trainee-access";

// Admin: create logins for every trainee who has none yet. The PINs are shown once.
export async function POST(request: Request) {
  const auth = await requireRole(request, ["admin"]);
  if (auth.response) return auth.response;
  if (auth.session!.role !== "admin") return Response.json({ error: "للإدارة فقط." }, { status: 403 });
  try {
    assertWriteAccess();
    const response = await supabaseRest("members?archived_at=is.null&select=id,full_name,member_code,login_username&login_username=is.null&order=full_name.asc&limit=60");
    if (!response.ok) throw new Error("members read failed");
    const members = await response.json() as Array<{ id: string; full_name: string; member_code: string | null; login_username: string | null }>;
    const accounts = [];
    const failed = [];
    for (const member of members) {
      try {
        const account = await issueTraineeAccount(member);
        accounts.push({ id: member.id, name: member.full_name, code: member.member_code, username: account.username, pin: account.pin });
      } catch (error) {
        console.error("members/accounts", member.id, error);
        failed.push(member.full_name);
      }
    }
    await audit(auth.session!.id, "create_trainee_accounts", "members", undefined, { created: accounts.length, failed: failed.length });
    return Response.json({ accounts, failed, remaining: members.length === 60 });
  } catch (error) {
    console.error("members/accounts", error);
    return Response.json({ error: "تعذر إنشاء الحسابات." }, { status: 503 });
  }
}
