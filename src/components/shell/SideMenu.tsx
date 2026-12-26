"use client";

import Link from "next/link";
import clsx from "clsx";
import { PanelLeft, type LucideIcon } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { ModeToggle } from "@/components/ModeToggle";

/** 일과 공부가 함께 쓰는 메뉴: 넓은 화면의 옆 메뉴와 폰의 맨 윗줄 */

/* 넓은 화면의 옆 메뉴를 아이콘만 남기고 접은 상태 — 브라우저에 기억 (Ctrl/⌘ + \ 로 토글) */
const COLLAPSE_KEY = "newb.sidebar.collapsed";
const COLLAPSE_EVENT = "newb-sidebar";
function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}
function subscribeCollapsed(cb: () => void) {
  window.addEventListener(COLLAPSE_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(COLLAPSE_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}
function setCollapsedStored(v: boolean) {
  try {
    localStorage.setItem(COLLAPSE_KEY, v ? "1" : "0");
  } catch {
    /* 저장이 막혀 있으면 이번 화면에서만 */
  }
  window.dispatchEvent(new Event(COLLAPSE_EVENT));
}

/** 메뉴를 접었는지. Ctrl/⌘ + \\ 로도 접는다 */
function useCollapsed() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
        e.preventDefault();
        setCollapsedStored(!readCollapsed());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
}

export interface Place {
  /** #으로 시작하면 한 화면 안에서 옮기는 것이라 보통 링크로 둔다 (공부) */
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  /** 빨간 숫자. 0이면 없다 */
  count?: number;
}

const badgeClass = "grid h-5.5 min-w-5.5 place-items-center rounded-full bg-[#c5341f] px-1.5 text-[13px] leading-none font-semibold text-white tabular";
export const Badge = ({ n, className }: { n: number; className?: string }) =>
  n > 0 && (
    <span className={clsx(badgeClass, className)}>
      <span className="sr-only">새 것 </span>
      {n > 99 ? "99+" : n}
      <span className="sr-only">개</span>
    </span>
  );

/** 옆 메뉴의 한 줄. 접으면 아이콘만 보이고 이름은 화면 읽기 프로그램과 풍선말로 남는다 */
function PlaceLink({ place: { href, label, icon: Icon, active, count = 0 }, collapsed }: { place: Place; collapsed: boolean }) {
  const As = href.startsWith("#") ? "a" : Link;
  return (
    <As
      href={href}
      title={label}
      aria-current={active ? "page" : undefined}
      className="relative flex min-h-11 shrink-0 items-center gap-3 rounded-xl px-3.5 text-[15px] text-muted hover:bg-sunken hover:text-ink aria-[current]:bg-sunken aria-[current]:font-semibold aria-[current]:text-ink aria-[current]:[&>svg]:text-accent"
    >
      <Icon aria-hidden className="size-5 shrink-0" strokeWidth={1.6} />
      <span className={collapsed ? "sr-only" : "max-lg:sr-only"}>{label}</span>
      <Badge n={count} className={clsx("absolute top-0.5 left-7.5", !collapsed && "lg:static lg:ml-auto")} />
    </As>
  );
}

/** 왼쪽 메뉴. 아래에 일 / 공부 전환과 메뉴 접기. before: 다른 쪽으로 떠나기 전에 정리할 것 */
export function SideMenu({ label, places, before }: { label: string; places: Place[]; before?: () => Promise<void> }) {
  const collapsed = useCollapsed();
  return (
    <aside className={clsx("sticky top-0 h-dvh w-19 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line bg-sidebar px-3 py-4.5 [scrollbar-width:none] max-md:hidden md:flex", !collapsed && "lg:w-57")}>
      <p aria-hidden className="flex min-h-11 shrink-0 items-center px-3.5 font-serif text-[22px] leading-none font-medium">
        <span className={clsx("ml-0.5", !collapsed && "lg:hidden")}>n</span>
        {!collapsed && <span className="max-lg:hidden">newb</span>}
      </p>
      <nav aria-label={label} className="flex flex-1 flex-col gap-1">
        {places.map((p) => (
          <PlaceLink key={p.href} place={p} collapsed={collapsed} />
        ))}
      </nav>
      <ModeToggle before={before} menu={collapsed ? "narrow" : "wide"} />
      <button
        type="button"
        onClick={() => setCollapsedStored(!collapsed)}
        title={`메뉴 ${collapsed ? "펼치기" : "접기"} (Ctrl + \\)`}
        className="hidden min-h-11 shrink-0 items-center gap-3 rounded-xl px-3.5 text-[15px] text-muted hover:bg-sunken hover:text-ink lg:flex"
      >
        <PanelLeft aria-hidden className="size-5 shrink-0" strokeWidth={1.6} />
        <span className={clsx(collapsed && "sr-only")}>메뉴 {collapsed ? "펼치기" : "접기"}</span>
      </button>
    </aside>
  );
}

/** 폰의 맨 윗줄: newb와 일 / 공부 전환 */
export const TopBar = ({ home, before }: { home: string; before?: () => Promise<void> }) => {
  const As = home.startsWith("#") ? "a" : Link;
  return (
    <div data-top-bar className="flex shrink-0 items-center justify-between pt-[max(8px,env(safe-area-inset-top))] pr-4 pl-5 md:hidden">
      <As href={home} className="font-serif text-[20px] leading-11 font-medium">
        newb
      </As>
      <ModeToggle before={before} />
    </div>
  );
};
