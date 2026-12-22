import { NextResponse } from "next/server";
import { endSession, sessionCookie } from "@/lib/account-session";

export async function POST(request: Request) {
  const response = await endSession(request)
    .then(() => NextResponse.json({ok:true}))
    .catch(() => NextResponse.json({error:"تعذّر إنهاء الجلسة على الخادم."},{status:503}));
  response.headers.set("Set-Cookie",sessionCookie());
  return response;
}
