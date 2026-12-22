import { NextResponse } from "next/server";
import { getSessionProfile } from "@/lib/request-auth";
import { sessionCookie } from "@/lib/account-session";
import { signInWithPassword, setAuthUserPassword } from "@/lib/supabase-auth";
import { traineePassword, TRAINEE_EMAIL_DOMAIN } from "@/lib/trainee-access";

const fail = (error:string,status=400) => NextResponse.json({error},{status});
export async function POST(request:Request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json" ||
      request.headers.get("sec-fetch-site") === "cross-site") return fail("طلب غير صالح.",403);
  const account = await getSessionProfile(request);
  if (!account?.email) return fail("سجّل الدخول من جديد.",401);
  try {
    const {current,password,confirm} = await request.json();
    if (![current,password,confirm].every(v => typeof v === "string" && v.length && v.length<=256))
      return fail("أكمل الحقول الثلاثة.");
    if (password !== confirm) return fail("التأكيد غير مطابق.");
    const pin = account.email.endsWith("@" + TRAINEE_EMAIL_DOMAIN);
    const secret = (value:string) => pin ? traineePassword(account.email.split("@")[0],
      value.replace(/[٠-٩]/g,d=>String(d.charCodeAt(0)-1632))) : value;
    if (pin ? !/^[0-9٠-٩]{6}$/.test(password) : password.trim().length<8 || Buffer.byteLength(password)>72)
      return fail(pin ? "أدخل رمزاً من 6 أرقام." : "استخدم 8 أحرف على الأقل وبحد أقصى 72 بايت.");
    if (secret(current) === secret(password)) return fail("اختر قيمة جديدة تختلف عن الحالية.");
    const verified = await signInWithPassword(account.email,secret(current));
    if (verified.status===429) return fail("محاولات كثيرة. حاول لاحقاً.",429);
    if (!verified.ok || (await verified.json()).user?.id !== account.id)
      return fail(pin ? "الرمز الحالي غير صحيح." : "كلمة المرور الحالية غير صحيحة.",403);
    const saved = await setAuthUserPassword(account.id,secret(password));
    if (!saved.ok) return fail("تعذّر الحفظ. جرّب قيمة أقوى أو أعد المحاولة لاحقاً.");
    return NextResponse.json({ok:true},{headers:{"Set-Cookie":sessionCookie()}});
  } catch { return fail("تعذّر تغيير بيانات الدخول الآن.",503); }
}
