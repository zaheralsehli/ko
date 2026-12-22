"use client";
import { visibleNavigation } from "@/lib/booking-navigation";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ReactNode } from "react";

const links = [["/portal/admin", "نظرة عامة"], ["/dashboard/today", "جدول اليوم"], ["/attendance/scan", "تسجيل الحضور بالكود"], ["/members", "المتدربون"], ["/coaches", "الكباتن والموظفون"], ["/dashboard/courses", "الدورات"], ["/schedule", "المواعيد والحجوزات"], ["/schedule/online", "مواعيد الأونلاين"], ["/dashboard/finance", "الحسابات والفواتير"], ["/store", "المتجر والمخزون"], ["/reports", "تقارير المستثمر"], ["/users", "المستخدمون"]] as const;

const menuPaths:Record<string,string>={
  "/portal/admin":"M3 10 12 3l9 7v11h-6v-7H9v7H3Z",
  "/dashboard/today":"M4 5h16v16H4zM8 3v5m8-5v5M4 11h16m-12 5h3",
  "/attendance/scan":"M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6M7 12h10M9 8v8m6-8v8",
  "/members":"M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21v-2a7 5 0 0 1 14 0v2M17 5q6 3 0 6m1 4q4 1 3 6",
  "/coaches":"M7 3h10v6a5 5 0 0 1-10 0ZM7 5H3q0 7 5 7m9-7h4q0 7-5 7m-4 2v6m-5 1h10",
  "/dashboard/courses":"m2 9 10-5 10 5-10 5zM6 12v5q6 5 12 0v-5m4-3v8",
  "/dashboard/finance":"M20 8H5a2 2 0 0 1 0-4h13v4M3 6v12q0 2 2 2h15V8m1 5h-6v3h6z",
  "/store":"m3 8 9-5 9 5v9l-9 5-9-5zM3 8l9 5 9-5m-9 5v9M8 5l9 5",
  "/reports":"M3 3v18h18M8 17v-5m5 5V6m5 11V9",
  "/users":"M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 21a7 6 0 0 1 14 0m3-14v6m-3-3h6",
};
function MenuIcon({href}:{href:string}){
  return <svg className="ko-menu-icon" aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={menuPaths[href]??"M17 8a5 5 0 1 1-10 0 5 5 0 1 1 10 0M4 21a8 6 0 0 1 16 0"}/></svg>;
}
export function AdminShell({ title, subtitle, children, action, active }: { title: string; subtitle?: string; children: ReactNode; action?: ReactNode; active?: string }) {
  const [viewer,setViewer] = useState<{role:string;full_name:string;supervisor:boolean;staffId?:string|null} | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/auth/me", {signal: controller.signal})
      .then(response => response.ok ? response.json() : null)
      .then(setViewer).catch(() => {});
    return () => controller.abort();
  }, []);
  const home = viewer ? "/portal/" + viewer.role : "/login";
  const fullView = viewer?.role === "admin" || viewer?.role === "investor";
  const pathname = usePathname();
  const [compact,setCompact]=useState(false);
  useEffect(()=>{
    try {setCompact(localStorage.getItem("ko.sidebar.compact")==="1");} catch {}
  },[]);
  const toggleLabel=compact?"توسيع القائمة":"تصغير القائمة";
  function toggleSize(){
    setCompact(!compact);
    try {localStorage.setItem("ko.sidebar.compact",compact?"0":"1");} catch {}
  }
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 720px)");
    const reset = () => setMenuOpen(false);
    mobile.addEventListener("change", reset);
    if (menuOpen && mobile.matches) {
      const previous = document.body.style.overflow;
      const opener = document.activeElement;
      document.body.style.overflow = "hidden";
      document.querySelector<HTMLButtonElement>(".ko-close-menu")?.focus({preventScroll:true});
      const escape = (event: KeyboardEvent) => { if (event.key === "Escape") reset(); };
      document.addEventListener("keydown", escape);
      return () => {
        mobile.removeEventListener("change", reset);
        document.removeEventListener("keydown", escape);
        document.body.style.overflow = previous;
        if (opener instanceof HTMLElement) opener.focus({preventScroll:true});
      };
    }
    return () => mobile.removeEventListener("change", reset);
  }, [menuOpen]);
  useEffect(() => { const timer = window.setTimeout(() => setMenuOpen(false), 0); return () => window.clearTimeout(timer); }, [pathname]);
  const tabs = ([[home, "الرئيسية", "⌂"], ["/attendance/scan", "الحضور", "▣"], ["/members", "المتدربون", "☺"], ["/dashboard/finance", "المالية", "▤"]] as const)
    .filter(([href]) => (href !== "/dashboard/finance" || fullView || viewer?.supervisor) && (href !== "/attendance/scan" || viewer?.role !== "investor"));
  const navigation: Array<readonly [string, string]> = [
    ...(viewer?.role === "coach" && viewer.staffId ? [[`/coaches/${viewer.staffId}`, "حسابي ومتدربيني"] as const] : []),
    ...links.filter(([path]) => visibleNavigation(path)).filter(([path]) => (fullView && !(viewer?.role === "investor" && path === "/attendance/scan")) || (viewer?.role === "coach" && !["/reports","/users","/store"].includes(path))),
  ];
  return <main dir="rtl" className={`app-shell data-shell ko-dashboard${compact?" ko-compact":""}${menuOpen ? " menu-open" : ""}`}><aside className="sidebar" id="ko-sidebar" onClick={event=>{if ((event.target as Element).closest("a")) setMenuOpen(false);}}><div className="ko-menu-head"><Link aria-label="بوابة النادي" className="brand ko-dashboard-brand" href={home}><img className="brand-logo" src="/ko-mark.png" alt="" width="44" height="44" /><span>KO <small>فايترز</small></span></Link>
      <button type="button" aria-label={toggleLabel} title={toggleLabel} aria-controls="ko-menu-links" aria-expanded={!compact} className="ko-menu-toggle" onClick={toggleSize}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="2" y="4" width="20" height="16" rx="3"/><path d="M15 4v16"/><path d={compact?"M10 9l-3 3 3 3":"M7 9l3 3-3 3"}/>
        </svg>
      </button>
      <button type="button" className="ko-close-menu" aria-label="إغلاق القائمة" onClick={()=>setMenuOpen(false)}>
        <svg width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button></div><div className="club-switcher"><img className="club-icon club-logo" src="/ko-mark.png" alt="" width="32" height="32" /><div><b>نادي KO</b><small>الفرع الرئيسي</small></div></div><nav id="ko-menu-links" aria-label="التنقل الرئيسي">{navigation.map(([href, label]) => <Link key={href} title={compact?label:undefined} aria-label={label} className={`nav-item ${active === href ? "active" : ""}`} href={href === "/portal/admin" ? home : href}><MenuIcon href={href}/><strong className="ko-link-text">{label}</strong></Link>)}</nav><div className="sidebar-bottom">{viewer && <Link className="nav-item" href="/settings" title="الإعدادات" aria-label="الإعدادات"><span aria-hidden="true">⚙</span><strong className="ko-link-text">الإعدادات</strong></Link>}<Link className="profile" title={viewer?.full_name} aria-label={viewer?.full_name||"الحساب"} href="/login"><span className="avatar owner">KO</span><div><b>{viewer?.full_name}</b><small>دخول آمن</small></div></Link></div></aside><section className="workspace" inert={menuOpen}><header className="topbar">
      <button className="ko-open-menu" type="button" aria-label="فتح القائمة" aria-expanded={menuOpen} aria-controls="ko-sidebar" onClick={()=>setMenuOpen(true)}>
        <svg width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 5h18M3 12h18M9 19h12"/></svg>
      </button>
      <strong className="ko-mobile-title">{title}</strong>
      <Link className="topbar-logo" href={home} aria-label="KO Fighters"><img src="/ko-mark.png" alt="" width="36" height="36" /></Link><Link className="portal-link" href={home}>لوحة إدارة KO</Link><div className="date-chip">المبالغ بالليرة السورية الجديدة</div></header><div className="content data-content"><section className="page-heading"><div><p className="eyebrow">نادي KO · إدارة النادي</p><h1>{title}</h1>{subtitle && <p className="subhead">{subtitle}</p>}</div>{(viewer?.role === "admin" || active !== "/coaches" && active !== "/users") && action}</section>{children}</div></section>
    <nav className="mobile-tabbar" aria-label="تنقل سريع">{tabs.map(([href, label, icon]) => <Link key={label} href={href} className={(active === href || (href === home && active === "/portal/admin")) ? "active" : ""}><span aria-hidden="true">{icon}</span>{label}</Link>)}
      <button type="button" aria-expanded={menuOpen} aria-controls="ko-sidebar" onClick={() => setMenuOpen(open => !open)}><span aria-hidden="true">☰</span>المزيد</button></nav>
    {menuOpen && <button type="button" className="mobile-scrim" tabIndex={-1} aria-hidden="true" onClick={() => setMenuOpen(false)} />}
  </main>;
}

export const money = (value: number | string | null | undefined) => `${new Intl.NumberFormat("ar-SY-u-nu-latn").format(Number(value ?? 0))} ل.س جديدة`;
export function LoadingState() { return <div className="data-state"><span className="loader" /> جارٍ تحميل البيانات…</div>; }
export function ErrorState({ message }: { message: string }) { return <div className="data-state error-state">{message}</div>; }
export function EmptyState({ title, detail }: { title: string; detail: string }) { return <div className="data-state"><b>{title}</b><small>{detail}</small></div>; }
export function StatusBadge({ children }: { children: ReactNode }) { return <span className="status-badge">{children}</span>; }
