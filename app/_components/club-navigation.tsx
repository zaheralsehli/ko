"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";

type Viewer = {
  role: "admin" | "investor" | "coach" | "customer";
  full_name: string;
  email: string;
  supervisor: boolean;
  staffId?: string | null;
  memberId?: string | null;
};
type Navigation = {
  viewer: Viewer | null;
  goBack: () => void;
  menuOpen: boolean;
  setMenuOpen: Dispatch<SetStateAction<boolean>>;
};
const NavigationContext = createContext<Navigation | null>(null);
export function useClubNavigation() {
  const state = useContext(NavigationContext);
  if (!state) throw new Error("Missing club navigation");
  return state;
}

// Keep the tab bar mounted across club routes. Leaving the club (including
// logout) unmounts the provider so another login never inherits these tabs.
export function ClubNavigation({children}: {children: ReactNode}) {
  const path = usePathname();
  const inside = /^\/(portal|members|coaches|attendance\/scan|dashboard\/(courses|finance|today)|users|store|settings|assets|finance|reports)(\/|$)/.test(path);
  return inside ? <ClubSession path={path}>{children}</ClubSession> : children;
}

function ClubSession({path, children}: {path:string; children:ReactNode}) {
  const router = useRouter();
  const [viewer,setViewer] = useState<Viewer | null>(null);
  // Keep only pages visited within this authenticated club session.
  const trail = useRef<string[]>([]);
  useEffect(() => {
    const url = path + window.location.search;
    const pages = trail.current;
    const index = pages.findIndex(item => item.split("?")[0] === path);
    if (index >= 0) pages.splice(index);
    pages.push(url);
    if (pages.length > 60) pages.shift();
  }, [path]);
  function goBack() {
    if (menuOpen) { setMenuOpen(false); return; }
    const previous = trail.current.at(-2);
    const home = viewer ? "/portal/" + viewer.role : "/members";
    const parent = ["/members","/coaches","/dashboard/finance","/dashboard/courses","/store"].find(base => path.startsWith(base + "/"));
    const destination = previous || parent || home;
    if (destination.split("?")[0] === path) { window.scrollTo({top:0}); return; }
    if (!previous) trail.current = [];
    router.replace(destination);
  }
  const [failed,setFailed] = useState(false);
  const [menuOpen,setMenuOpen] = useState(false);
  useEffect(() => {
    let identity: string | undefined;
    let pending: AbortController | undefined;
    async function refresh() {
      if (pending) return;
      const controller = new AbortController();
      pending = controller;
      try {
        const response = await fetch("/api/auth/me", {signal:controller.signal, cache:"no-store"});
        if (response.status === 401) {
          setViewer(null);
          router.replace("/login");
          return;
        }
        if (!response.ok) throw new Error();
        const account: Viewer = await response.json();
        if (controller.signal.aborted) return;
        const next = JSON.stringify([account.email,account.role,account.supervisor,account.staffId]);
        if (identity && identity !== next) { window.location.reload(); return; }
        identity = next;
        setFailed(false);
        setViewer(account);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally { pending = undefined; }
    }
    const resume = () => { if (!document.hidden) void refresh(); };
    void refresh();
    document.addEventListener("visibilitychange",resume);
    return () => {
      pending?.abort();
      document.removeEventListener("visibilitychange",resume);
    };
  },[router]);

  if (failed && !viewer) return <main className="portal-loading">
    تعذّر تحميل الحساب. <button className="secondary-button" onClick={()=>window.location.reload()}>إعادة المحاولة</button>
  </main>;
  return <NavigationContext.Provider value={{viewer,menuOpen,setMenuOpen,goBack}}>
    {children}
    {viewer && viewer.role !== "customer" && <MobileTabs viewer={viewer} path={path} />}
  </NavigationContext.Provider>;
}

function MobileTabs({viewer,path}: {viewer:Viewer; path:string}) {
  const {menuOpen,setMenuOpen} = useClubNavigation();
  const home = "/portal/" + viewer.role;
  const tabs = [
    [home, "الرئيسية", "⌂"],
    ["/attendance/scan", "الحضور", "▣"],
    ["/members", "المتدربون", "☺"],
    ["/dashboard/finance", "المالية", "▤"],
  ].filter(([href]) => (href !== "/dashboard/finance" || viewer.role === "admin" || viewer.role === "investor" || viewer.supervisor)
    && (href !== "/attendance/scan" || viewer.role !== "investor"));
  return <nav className="mobile-tabbar" aria-label="تنقل سريع">
    {tabs.map(([href,label,icon]) => {
      const selected = path === href || path.startsWith(href + "/");
      return <Link key={href} href={href} aria-current={selected ? "page" : undefined}
        className={selected ? "active" : ""} onClick={event => {
          setMenuOpen(false);
          if (path === href && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
            event.preventDefault();
            window.scrollTo({top:0});
          }
        }}><span aria-hidden="true">{icon}</span>{label}</Link>;
    })}
    <button type="button" aria-expanded={menuOpen} aria-controls="ko-sidebar" onClick={()=>setMenuOpen(open=>!open)}>
      <span aria-hidden="true">☰</span>المزيد
    </button>
  </nav>;
}
