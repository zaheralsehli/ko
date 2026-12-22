import { NextResponse } from "next/server";
import { startSession } from "@/lib/account-session";
import { signInWithPassword } from "@/lib/supabase-auth";
import { supabaseRest } from "@/lib/supabase-rest";
import type { AppRole } from "@/lib/request-auth";
import { isTraineeUsername, traineeEmail, traineePassword } from "@/lib/trainee-access";

const roles: AppRole[] = ["admin", "coach", "investor", "customer"];

export async function POST(request: Request) {
  try {
    const body = await request.json() as { email?: unknown; password?: unknown };
    const identifier = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    let password = typeof body.password === "string" ? body.password : "";
    if (!identifier || !password) return NextResponse.json({ error: "أدخل اسم المستخدم أو البريد وكلمة المرور." }, { status: 400 });
    let email = identifier;
    if (!identifier.includes("@")) {
      // "1001", "١٠٠١" and "ko1001" all mean the same trainee.
      const digits = identifier.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660));
      const username = /^\d{3,}$/.test(digits) ? `ko${digits}` : digits;
      // Trainees sign in with a short username and a 6-digit PIN.
      const pin = password.trim().replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660));
      if (!isTraineeUsername(username) || !/^\d{6}$/.test(pin)) return NextResponse.json({ error: "اسم المستخدم أو الرمز غير صحيح." }, { status: 401 });
      email = traineeEmail(username);
      password = traineePassword(username, pin);
    }
    const login = await signInWithPassword(email, password);
    if (!login.ok) return NextResponse.json({ error: "بيانات الدخول غير صحيحة أو الحساب غير مفعّل." }, { status: 401 });
    const session = await login.json() as { access_token: string; user: { id: string } };
    const profileResponse = await supabaseRest(`profiles?select=role,full_name,active&id=eq.${session.user.id}&limit=1`);
    if (!profileResponse.ok) return NextResponse.json({ error: "تعذر التحقق من صلاحيات الحساب." }, { status: 503 });
    const [profile] = await profileResponse.json() as Array<{ role: AppRole; full_name: string; active: boolean }>;
    if (!profile?.active || !roles.includes(profile.role)) return NextResponse.json({ error: "لا يوجد دور مفعّل لهذا الحساب. راجع الإدارة." }, { status: 403 });
    const response = NextResponse.json({ role: profile.role, fullName: profile.full_name });
    response.headers.set("Set-Cookie", await startSession(session.user.id));
    return response;
  } catch { return NextResponse.json({ error: "تعذر تسجيل الدخول الآن." }, { status: 500 }); }
}
