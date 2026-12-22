"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { AdminShell } from "@/app/_components/admin-shell";
import { CheckinCard, sendCheckin, type CheckinResult } from "@/app/_components/checkin-result";

type Today = { day: string; count: number; checkins: Array<{ at: string; id: string; name: string; code: string | null; course: string | null }> };
type Detector = { detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>> };
declare global { interface Window { BarcodeDetector?: new (options: { formats: string[] }) => Detector } }

/** Door scanner: camera scanning where the browser supports it, otherwise the phone's own camera opens the link. */
export default function ScanPage() {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const busy = useRef(false);
  const lastCode = useRef({ code: "", at: 0 });
  const [scanning, setScanning] = useState(false);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [result, setResult] = useState<CheckinResult | null>(null);
  const [error, setError] = useState("");
  const [today, setToday] = useState<Today | null>(null);

  const loadToday = useCallback(() => {
    fetch("/api/attendance/checkin", { cache: "no-store" }).then(r => r.ok ? r.json() : null).then(setToday).catch(() => undefined);
  }, []);
  useEffect(() => {
    loadToday();
    const timer = window.setTimeout(() => setSupported(typeof window.BarcodeDetector === "function" && !!navigator.mediaDevices?.getUserMedia), 0);
    return () => window.clearTimeout(timer);
  }, [loadToday]);

  const submit = useCallback(async (code: string) => {
    const now = Date.now();
    if (busy.current || (lastCode.current.code === code && now - lastCode.current.at < 4000)) return;
    busy.current = true;
    lastCode.current = { code, at: now };
    const outcome = await sendCheckin(code);
    busy.current = false;
    if (outcome.ok) { setResult(outcome.result); setError(""); navigator.vibrate?.(120); loadToday(); }
    else { setResult(null); setError(outcome.error); navigator.vibrate?.([80, 60, 80]); }
  }, [loadToday]);

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    setScanning(false);
  }, []);
  useEffect(() => stop, [stop]);

  async function start() {
    if (!window.BarcodeDetector) return;
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      const element = video.current!;
      element.srcObject = stream.current;
      await element.play();
      setScanning(true);
      const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      const tick = async () => {
        if (!stream.current) return;
        try {
          const codes = await detector.detect(element);
          if (codes[0]?.rawValue) await submit(codes[0].rawValue);
        } catch { /* next frame */ }
        if (stream.current) window.setTimeout(tick, 350);
      };
      void tick();
    } catch {
      setError("ما قدرنا نفتح الكاميرا. اسمح للمتصفح بالكاميرا، أو امسح الكود بكاميرا الجوال العادية.");
      stop();
    }
  }
  function manual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("code") ?? "").trim();
    if (value) void submit(value);
  }

  return <AdminShell title="تسجيل الحضور بالكود" subtitle="امسح كود المتدرب على الباب" active="/attendance/scan">
    <section className="scan-layout">
      <article className="panel scan-panel">
        <div className={`scan-video ${scanning ? "on" : ""}`}><video ref={video} playsInline muted /></div>
        {supported === false && <p className="scan-hint">هالمتصفح ما بيدعم المسح المباشر. افتح كاميرا الجوال العادية ووجّهها على كود المتدرب، رح يفتح رابط ويسجّل الحضور لحاله.</p>}
        {supported && (scanning
          ? <button className="secondary-button" onClick={stop}>إيقاف الكاميرا</button>
          : <button className="primary-button" onClick={start}>تشغيل الكاميرا والمسح</button>)}
        {result && <CheckinCard result={result} />}
        {error && <p className="checkin-error" role="alert">{error}</p>}
        <details className="scan-manual"><summary>إدخال الكود يدوياً</summary>
          <form onSubmit={manual} className="inline-form"><input name="code" placeholder="الصق الرابط أو الكود" /><button className="secondary-button">تسجيل</button></form>
        </details>
      </article>
      <article className="panel">
        <div className="panel-heading"><h2>حضور اليوم</h2><b>{today?.count ?? 0}</b></div>
        {today?.checkins.length ? <ul className="trainee-list">{today.checkins.map(row => <li key={row.id}>
          <span><b>{row.name}</b><small>{row.course ?? "بدون دورة فعّالة"}</small></span>
          <em>{new Date(row.at).toLocaleTimeString("ar-SY-u-nu-latn", { timeZone: "Asia/Damascus", hour: "numeric", minute: "2-digit" })}</em>
        </li>)}</ul> : <p className="muted">ما حدا سجّل حضور بالكود اليوم.</p>}
      </article>
    </section>
  </AdminShell>;
}
