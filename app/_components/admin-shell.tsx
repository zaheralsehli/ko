"use client";
import { visibleNavigation } from "@/lib/booking-navigation";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ReactNode } from "react";

const links = [["/portal/admin", "نظرة عامة"], ["/dashboard/today", "جدول اليوم"], ["/attendance/scan", "تسجيل الحضور بالكود"], ["/members", "المتدربون"], ["/coaches", "الكباتن والموظفون"], ["/dashboard/courses", "الدورات"], ["/schedule", "المواعيد والحجوزات"], ["/schedule/online", "مواعيد الأونلاين"], ["/dashboard/finance", "الحسابات والفواتير"], ["/store", "المتجر والمخزون"], ["/reports", "تقارير المستثمر"], ["/users", "المستخدمون"]] as const;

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
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setMenuOpen(false), 0); return () => window.clearTimeout(timer); }, [pathname]);
  const tabs = ([[home, "الرئيسية", "⌂"], ["/attendance/scan", "الحضور", "▣"], ["/members", "المتدربون", "☺"], ["/dashboard/finance", "المالية", "▤"]] as const)
    .filter(([href]) => (href !== "/dashboard/finance" || fullView || viewer?.supervisor) && (href !== "/attendance/scan" || viewer?.role !== "investor"));
  const navigation: Array<readonly [string, string]> = [
    ...(viewer?.role === "coach" && viewer.staffId ? [[`/coaches/${viewer.staffId}`, "حسابي ومتدربيني"] as const] : []),
    ...links.filter(([path]) => visibleNavigation(path)).filter(([path]) => (fullView && !(viewer?.role === "investor" && path === "/attendance/scan")) || (viewer?.role === "coach" && !["/reports","/users","/store"].includes(path))),
  ];
  return <main dir="rtl" className={`app-shell data-shell ko-dashboard${menuOpen ? " menu-open" : ""}`}><aside className="sidebar" id="ko-sidebar"><Link className="brand ko-dashboard-brand" href={home}><img className="brand-logo" src="/ko-mark.png" alt="" width="44" height="44" /><span>KO <small>فايترز</small></span></Link><div className="club-switcher"><img className="club-icon club-logo" src="/ko-mark.png" alt="" width="32" height="32" /><div><b>نادي KO</b><small>الفرع الرئيسي</small></div></div><nav aria-label="التنقل الرئيسي">{navigation.map(([href, label]) => <Link key={href} className={`nav-item ${active === href ? "active" : ""}`} href={href === "/portal/admin" ? home : href}><span>◆</span>{label}</Link>)}</nav><div className="sidebar-bottom">{fullView && <Link className="nav-item" href="/settings"><span>⚙</span>الإعدادات</Link>}<Link className="profile" href="/login"><span className="avatar owner">KO</span><div><b>{viewer?.full_name}</b><small>دخول آمن</small></div></Link></div></aside><section className="workspace"><header className="topbar"><Link className="topbar-logo" href={home} aria-label="KO Fighters"><img src="/ko-mark.png" alt="" width="36" height="36" /></Link><Link className="portal-link" href={home}>لوحة إدارة KO</Link><div className="date-chip">المبالغ بالليرة السورية الجديدة</div></header><div className="content data-content"><section className="page-heading"><div><p className="eyebrow">نادي KO · إدارة النادي</p><h1>{title}</h1>{subtitle && <p className="subhead">{subtitle}</p>}</div>{(viewer?.role === "admin" || active !== "/coaches" && active !== "/users") && action}</section>{children}</div></section>
    <nav className="mobile-tabbar" aria-label="تنقل سريع">{tabs.map(([href, label, icon]) => <Link key={label} href={href} className={(active === href || (href === home && active === "/portal/admin")) ? "active" : ""}><span aria-hidden="true">{icon}</span>{label}</Link>)}
      <button type="button" aria-expanded={menuOpen} aria-controls="ko-sidebar" onClick={() => setMenuOpen(open => !open)}><span aria-hidden="true">☰</span>المزيد</button></nav>
    {menuOpen && <button type="button" className="mobile-scrim" aria-label="إغلاق القائمة" onClick={() => setMenuOpen(false)} />}
  </main>;
}

export const money = (value: number | string | null | undefined) => `${new Intl.NumberFormat("ar-SY").format(Number(value ?? 0))} ل.س جديدة`;
export function LoadingState() { return <div className="data-state"><span className="loader" /> جارٍ تحميل البيانات…</div>; }
export function ErrorState({ message }: { message: string }) { return <div className="data-state error-state">{message}</div>; }
export function EmptyState({ title, detail }: { title: string; detail: string }) { return <div className="data-state"><b>{title}</b><small>{detail}</small></div>; }
export function StatusBadge({ children }: { children: ReactNode }) { return <span className="status-badge">{children}</span>; }
