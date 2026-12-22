"use client";
import { FormEvent, useState } from "react";
import styles from "./password-settings.module.css";

export function PasswordSettings({pin=false}:{pin?:boolean}) {
  const [visible,show] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [done,setDone] = useState(false);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    if (body.password !== body.confirm) return setError("التأكيد غير مطابق.");
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/password",{
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)
      });
      if (!response.ok) return setError((await response.json()).error);
      form.reset();
      setDone(true);
    } catch { setError("تعذّر الاتصال بالخادم. حاول مرة ثانية."); }
    finally { setBusy(false); }
  }
  return <section className={styles.card}>
    <h2>{pin ? "تغيير رمز الدخول" : "تغيير كلمة المرور"}</h2>
    {done ? <p role="status">تم التغيير وإنهاء الجلسات. <a href="/login">سجّل الدخول من جديد</a></p> : <>
      <p>{pin ? "اختر رمزاً من 6 أرقام." : "استخدم 8 أحرف على الأقل."} عند الحفظ رح تحتاج تسجّل الدخول من جديد على كل الأجهزة.</p>
      <form onSubmit={submit}>
        {["current","password","confirm"].map((name,i)=><label key={name}>
          {(pin ? ["الرمز الحالي","الرمز الجديد","تأكيد الرمز الجديد"] :
            ["كلمة المرور الحالية","كلمة المرور الجديدة","تأكيد كلمة المرور الجديدة"])[i]}
          <input required name={name} dir="ltr" type={visible?"text":"password"}
            inputMode={pin?"numeric":undefined} minLength={pin?6:i?8:1} maxLength={pin?6:256}
            autoComplete={i?"new-password":"current-password"} />
        </label>)}
        <label className={styles.toggle}><input type="checkbox" checked={visible}
          onChange={event=>show(event.target.checked)} />{pin?"إظهار الرموز":"إظهار كلمات المرور"}</label>
        {error && <strong role="alert">{error}</strong>}
        <button className="primary-button" disabled={busy}>{busy?"جارٍ الحفظ…":"حفظ التغيير"}</button>
      </form>
    </>}
  </section>;
}
