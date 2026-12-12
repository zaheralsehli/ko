import { NextResponse } from "next/server";
import { getSessionProfile } from "@/lib/request-auth";

export async function GET(request: Request) {
  const session = await getSessionProfile(request);
  if (!session) return NextResponse.json({ error: "انتهت الجلسة أو الحساب غير مفعّل." }, { status: 401 });
  return NextResponse.json({ supervisor: session.supervisor, email: session.email, full_name: session.fullName, role: session.role, staffId: session.staffId, memberId: session.memberId });
}
