import { audit } from "@/lib/api-utils";
import { denied, personAccess } from "@/lib/person-access";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";
import { issueTraineeAccount, qrCode, qrSvg } from "@/lib/trainee-access";

type Context = { params: Promise<{ id: string }> };

async function memberRow(id: string) {
  const response = await supabaseRest(`members?archived_at=is.null&select=id,full_name,member_code,login_username,qr_version&id=eq.${id}&limit=1`);
  if (!response.ok) throw new Error("member read failed");
  const [row] = await response.json() as Array<{ id: string; full_name: string; member_code: string | null; login_username: string | null; qr_version: number }>;
  return row;
}

// The trainee's login name and attendance QR, for staff who look after them.
export async function GET(request: Request, context: Context) {
  const { id } = await context.params;
  const { access, response } = await personAccess(request, "member", id);
  if (response) return response;
  if (access.session.role === "customer") return denied();
  try {
    const member = await memberRow(id);
    const link = `${new URL(request.url).origin}/attend/${qrCode(member.id, member.qr_version)}`;
    return Response.json({ username: member.login_username, canEdit: access.canEdit, qr: qrSvg(link), link });
  } catch (error) {
    console.error("members/[id]/account", error);
    return Response.json({ error: "تعذر تحميل حساب المتدرب." }, { status: 503 });
  }
}

// Create the account, or set a new PIN. action "revoke-qr" replaces the QR card.
export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  const { access, response } = await personAccess(request, "member", id);
  if (response) return response;
  if (!access.canEdit || access.session.role === "customer") return denied();
  const body = await request.json().catch(() => ({})) as { action?: string };
  try {
    assertWriteAccess();
    const member = await memberRow(id);
    if (body.action === "revoke-qr") {
      const update = await supabaseRest(`members?id=eq.${id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ qr_version: member.qr_version + 1 }) });
      if (!update.ok) throw new Error("qr update failed");
      await audit(access.session.id, "revoke_member_qr", "members", id);
      return Response.json({ ok: true });
    }
    const account = await issueTraineeAccount(member);
    await audit(access.session.id, account.created ? "create_trainee_account" : "reset_trainee_pin", "members", id, { username: account.username });
    return Response.json(account, { status: account.created ? 201 : 200 });
  } catch (error) {
    console.error("members/[id]/account", error);
    return Response.json({ error: "تعذر تجهيز حساب المتدرب." }, { status: 503 });
  }
}
