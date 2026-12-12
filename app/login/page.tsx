"use client";
import Link from "next/link";
import { FormEvent, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

const subscribe = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

export default function LoginPage() {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const ready = useSyncExternalStore(subscribe, clientReady, serverReady);
  const router = useRouter();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || loading) return;
    setLoading(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "تعذر الدخول.");
        return;
      }
      const next = new URLSearchParams(window.location.search).get("next");
      if (next && next.startsWith("/") && !next.startsWith("//")) { router.push(next); return; }
      router.push(data.role === "customer" ? "/me" : `/portal/${data.role}`);
    } catch {
      setError("تعذر الاتصال. حاول مرة أخرى.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main dir="rtl" className="login-page ko-login-page">
      <section className="login-hero">
        <div className="brand"><span className="brand-mark">KO</span>KO <small>FIGHTERS</small></div>
        <p className="eyebrow">إدارة KO Fighters بثقة</p>
        <h1>كل شخص يرى ما يخصّه.<br />وكل رقم له أثر موثّق.</h1>
        <ul>
          <li>دخول مستقل وآمن للإدارة والكوتش والمستثمر</li>
          <li>متجر بسيط وواضح للمتدربين والعملاء</li>
          <li>سجل مالي وفواتير قابلة للتدقيق</li>
        </ul>
        <Link href="/shop">تصفح متجر KO ←</Link>
      </section>
      <section className="login-card">
        <div>
          <p className="eyebrow">{ready && window.location.hostname.startsWith("ko-demo.") ? "نسخة تجريبية · KO Demo" : "تسجيل الدخول"}</p>
          <h2>أهلاً بعودتك إلى KO</h2>
          <p>أدخل حسابك للوصول إلى بوابتك الخاصة.</p>
        </div>
        <form method="post" onSubmit={submit}>
          <label>اسم المستخدم أو البريد<input name="email" type="text" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" placeholder="ko1001 أو name@kofighters.com" required /></label>
          <label>كلمة المرور أو الرمز<input name="password" type="password" autoComplete="current-password" placeholder="••••••" required /></label>
          <small className="login-hint">المتدرب: اسم المستخدم والرمز من ٦ أرقام اللي عطاك ياهن النادي.</small>
          {error && <p className="form-error">{error}</p>}
          <button type="submit" className="primary-button wide" disabled={!ready || loading}>
            {loading ? "جارِ التحقق…" : "دخول آمن"}
          </button>
        </form>
        <small>لإنشاء حساب جديد، تواصل مع إدارة KO Fighters.</small>
      </section>
    </main>
  );
}
