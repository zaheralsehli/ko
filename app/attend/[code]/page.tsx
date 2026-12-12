"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { CheckinCard, sendCheckin, type CheckinResult } from "@/app/_components/checkin-result";

/** Opened when staff scan a trainee's QR with the phone camera. */
export default function AttendLink() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const [result, setResult] = useState<CheckinResult | null>(null);
  const [error, setError] = useState("");
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    sendCheckin(decodeURIComponent(code)).then(outcome => {
      if (outcome.ok) { setResult(outcome.result); return; }
      if (outcome.status === 401) { router.replace(`/login?next=${encodeURIComponent(`/attend/${code}`)}`); return; }
      setError(outcome.status === 403 ? "تسجيل الحضور للكباتن والإدارة. اعرض الكود للكابتن على الباب." : outcome.error);
    });
  }, [code, router]);
  return <main className="checkin-page" dir="rtl">
    <header><img src="/ko-mark.png" alt="KO" width="40" height="40" /><b>تسجيل الحضور</b></header>
    {result ? <CheckinCard result={result} /> : error ? <p className="checkin-error" role="alert">{error}</p> : <p className="muted">جارٍ التسجيل…</p>}
    <nav><Link className="primary-button" href="/attendance/scan">امسح متدرب تاني</Link></nav>
  </main>;
}
