import { createHash, randomBytes } from "node:crypto";
import { supabaseRest } from "./supabase-rest";

const lifetime = 30 * 24 * 3600;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
export function sessionCookie(token = "") {
  return `__Host-ko_session=${token}; Path=/; Max-Age=${token ? lifetime : 0}; HttpOnly; Secure; SameSite=Lax`;
}
function sessionHash(request: Request) {
  const token = request.headers.get("cookie")?.match(/(?:^|;\s*)__Host-ko_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  return token && hash(token);
}
export async function startSession(userId: string) {
  const token = randomBytes(32).toString("hex");
  const result = await supabaseRest("ko_app_sessions", {
    method: "POST", body: JSON.stringify({user_id:userId, token_hash:hash(token)})
  });
  if (!result.ok) throw new Error("Session unavailable");
  await supabaseRest("ko_app_sessions?expires_at=lte.now", {method:"DELETE"}).catch(() => null);
  return sessionCookie(token);
}
export async function sessionUser(request: Request) {
  const p_hash = sessionHash(request);
  if (!p_hash) return null;
  const response = await supabaseRest("rpc/ko_session_user", {
    method:"POST", cache:"no-store", body:JSON.stringify({p_hash})
  });
  if (!response.ok) return null;
  const [user] = await response.json() as {id:string;email:string}[];
  return user;
}
export async function endSession(request: Request) {
  const value = sessionHash(request);
  if (!value) return;
  const result = await supabaseRest(`ko_app_sessions?token_hash=eq.${value}`,{method:"DELETE"});
  if (!result.ok) throw new Error("Session unavailable");
}
