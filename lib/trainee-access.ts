import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import qrcode from "qrcode-generator";
import { createAuthUser, deleteAuthUser, setAuthUserPassword } from "./supabase-auth";
import { supabaseRest } from "./supabase-rest";

/** Trainee logins are a short username (ko1001) and a 6-digit PIN. */
export const TRAINEE_EMAIL_DOMAIN = "trainee.kofighters.example.com";
const USERNAME = /^[a-z][a-z0-9]{2,29}$/;

function key() {
  const base = process.env.KO_QR_SECRET || process.env.SUPABASE_SECRET_KEY;
  if (!base) throw new Error("No secret configured for trainee access");
  return createHmac("sha256", base).update("ko-trainee-v1").digest();
}

export function isTraineeUsername(value: string) { return USERNAME.test(value); }
export function traineeEmail(username: string) { return `${username.toLowerCase()}@${TRAINEE_EMAIL_DOMAIN}`; }

/**
 * The auth server requires long passwords; the trainee only types the PIN.
 * The server stretches it with a per-user secret suffix, so the stored password is strong.
 */
export function traineePassword(username: string, pin: string) {
  const suffix = createHmac("sha256", key()).update(`pw:${username.toLowerCase()}`).digest("base64url").slice(0, 14);
  return `ko-${pin}-${suffix}`;
}

export function newPin() { return String(randomInt(0, 1_000_000)).padStart(6, "0"); }

function signature(memberId: string, version: number) {
  return createHmac("sha256", key()).update(`qr:${memberId}.${version}`).digest("base64url").slice(0, 16);
}
export function qrCode(memberId: string, version: number) { return `${memberId}.${version}.${signature(memberId, version)}`; }
export function parseQrCode(code: string): { memberId: string; version: number } | null {
  const match = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(\d{1,6})\.([A-Za-z0-9_-]{16})$/i.exec(code.trim());
  if (!match) return null;
  const expected = Buffer.from(signature(match[1].toLowerCase(), Number(match[2])));
  const given = Buffer.from(match[3]);
  return expected.length === given.length && timingSafeEqual(expected, given) ? { memberId: match[1].toLowerCase(), version: Number(match[2]) } : null;
}
/** Accepts the bare code or a scanned check-in link. */
export function codeFromScan(value: string) {
  const text = value.trim();
  const inLink = /\/attend\/([^/?#\s]+)/.exec(text);
  return decodeURIComponent(inLink ? inLink[1] : text);
}
export function qrSvg(text: string) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
}

type MemberRow = { id: string; full_name: string; login_username: string | null };

/** Creates the trainee's login, or gives it a new PIN when it already exists. */
export async function issueTraineeAccount(member: MemberRow): Promise<{ username: string; pin: string; created: boolean }> {
  const pin = newPin();
  if (member.login_username) {
    const profile = await supabaseRest(`profiles?select=id&member_id=eq.${member.id}&role=eq.customer&limit=1`);
    const [row] = profile.ok ? await profile.json() as Array<{ id: string }> : [];
    if (row) {
      const update = await setAuthUserPassword(row.id, traineePassword(member.login_username, pin));
      if (!update.ok) throw new Error("password reset failed");
      return { username: member.login_username, pin, created: false };
    }
  }
  const next = await supabaseRest("rpc/next_trainee_username", { method: "POST", body: "{}" });
  if (!next.ok) throw new Error("username failed");
  const username = String(await next.json());
  let userId = "";
  try {
    const created = await createAuthUser(traineeEmail(username), traineePassword(username, pin), member.full_name);
    if (!created.ok) throw new Error("auth user failed");
    const body = await created.json() as { id?: string; user?: { id?: string } };
    userId = body.user?.id ?? body.id ?? "";
    if (!userId) throw new Error("auth user id missing");
    const profile = await supabaseRest("profiles", { method: "POST", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ id: userId, full_name: member.full_name, role: "customer", active: true, member_id: member.id }) });
    if (!profile.ok) throw new Error("profile failed");
    const link = await supabaseRest(`members?id=eq.${member.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ login_username: username }) });
    if (!link.ok) throw new Error("member link failed");
    return { username, pin, created: true };
  } catch (error) {
    if (userId) {
      await supabaseRest(`profiles?id=eq.${userId}`, { method: "DELETE" }).catch(() => undefined);
      await deleteAuthUser(userId).catch(() => undefined);
    }
    throw error;
  }
}
