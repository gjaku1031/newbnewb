"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { BookOpen, Ellipsis, ListTodo, MessageCircleQuestionMark, NotebookPen, PanelLeft, Plug, Settings, Shuffle, Sun, type LucideIcon } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ModeToggle } from "@/components/ModeToggle";
import { Sheet } from "@/components/Sheet";
import { useMcpStatus, useReschedule } from "@/components/workspace/hooks";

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

interface Place {
  href: string;
  label: string;
  icon: LucideIcon;
  /** 이름 아래 작은 글 */
  note?: string;
}
const MAIN: Place[] = [
  { href: "/", label: "오늘", icon: Sun },
  { href: "/tasks", label: "작업", icon: ListTodo },
  { href: "/wiki", label: "위키", icon: BookOpen },
  { href: "/memos", label: "메모", icon: NotebookPen },
];
const SETTINGS: Place = { href: "/settings", label: "설정", icon: Settings };

/** 폰에서는 '더보기'에 들어가는 곳들 */
function useRest() {
  const proposal = useReschedule();
  const mcp = useMcpStatus();
  const records: Place[] = [{ href: "/questions", label: "질문 기록", icon: MessageCircleQuestionMark }];
  // 아직 반영하지 않은 재배치 제안이 있을 때만
  if (proposal && !proposal.appliedAt) records.push({ href: "/reschedule", label: `재배치 제안 ${proposal.items.length}건`, icon: Shuffle, note: proposal.summary });
  const claude: Place = { href: "/settings#claude", label: mcp.connections > 0 ? "Claude Desktop 연결됨" : "Claude Desktop 연결 전", icon: Plug };
  return { records, claude };
}

const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/"));

/** 옆 메뉴와 더보기의 한 줄. slim이면 아이콘만 보이고 이름은 화면 읽기 프로그램과 풍선말로 남는다 */
function PlaceLink({ place: { href, label, icon: Icon, note }, slim, onClick }: { place: Place; slim?: "lg" | "always"; onClick?: () => void }) {
  const active = isActive(usePathname(), href);
  return (
    <Link
      href={href}
      onClick={onClick}
      title={slim && label}
      aria-current={active ? "page" : undefined}
      className={clsx(
        "flex shrink-0 items-center gap-3 rounded-xl hover:bg-sunken hover:text-ink",
        slim ? "min-h-11 px-3.5 text-[15px] text-muted aria-[current]:bg-sunken" : "min-h-13 px-3 py-1.5 aria-[current]:bg-accent-soft",
        "aria-[current]:font-semibold aria-[current]:text-ink aria-[current]:[&>svg]:text-accent",
      )}
    >
      <Icon aria-hidden className="size-5 shrink-0" strokeWidth={1.6} />
      <span className={clsx("min-w-0", slim === "always" && "sr-only", slim === "lg" && "max-lg:sr-only")}>
        {label}
        {note && <span className="line-clamp-2 text-[13px] font-normal text-muted">{note}</span>}
      </span>
    </Link>
  );
}

function SideMenu({ collapsed }: { collapsed: boolean }) {
  const { records, claude } = useRest();
  const slim = collapsed ? "always" : "lg";
  return (
    <aside className={clsx("sticky top-0 h-dvh w-19 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line bg-sidebar px-3 py-4.5 [scrollbar-width:none] max-md:hidden md:flex", !collapsed && "lg:w-57")}>
      <p aria-hidden className="flex min-h-11 shrink-0 items-center px-3.5 font-serif text-[22px] leading-none font-medium">
        <span className={clsx("ml-0.5", !collapsed && "lg:hidden")}>n</span>
        {!collapsed && <span className="max-lg:hidden">newb</span>}
      </p>
      <nav aria-label="메뉴" className="flex flex-1 flex-col gap-1">
        {[...MAIN, ...records].map((p) => (
          <PlaceLink key={p.href} place={p} slim={slim} />
        ))}
        <div className="flex-1" />
        <PlaceLink place={SETTINGS} slim={slim} />
        <PlaceLink place={claude} slim={slim} />
      </nav>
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

function BottomTabs() {
  const pathname = usePathname();
  const { records, claude } = useRest();
  const [more, setMore] = useState(false);
  const tab = "flex min-h-13.5 flex-col items-center justify-center gap-[3px] rounded-xl text-[13px] text-muted aria-[current]:font-semibold aria-[current]:text-ink aria-[current]:[&_svg]:text-accent";
  return (
    <nav aria-label="메뉴" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-bg px-2.5 pt-1.5 pb-[max(8px,env(safe-area-inset-bottom))] md:hidden">
      {MAIN.map(({ href, label, icon: Icon }) => (
        <Link key={href} href={href} aria-current={isActive(pathname, href) ? "page" : undefined} className={tab}>
          <Icon aria-hidden className="size-5" strokeWidth={1.6} />
          {label}
        </Link>
      ))}
      <button type="button" aria-haspopup="dialog" aria-current={MAIN.some((p) => isActive(pathname, p.href)) ? undefined : "true"} onClick={() => setMore(true)} className={tab}>
        <Ellipsis aria-hidden className="size-5" strokeWidth={1.6} />
        더보기
      </button>
      {more && (
        <Sheet title="더보기" closeButton onClose={() => setMore(false)}>
          <div className="-mx-3 flex flex-col">
            {[...records, SETTINGS, claude].map((p) => (
              <PlaceLink key={p.href} place={p} onClick={() => setMore(false)} />
            ))}
          </div>
        </Sheet>
      )}
    </nav>
  );
}

/** 화면의 틀: 넓으면 왼쪽 메뉴, 폰이면 아래 탭. 일 / 공부 전환은 늘 오른쪽 위 같은 자리 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
  const wiki = isActive(usePathname(), "/wiki");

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

  return (
    <div className="flex min-h-dvh">
      <SideMenu collapsed={collapsed} />
      <div className="relative min-w-0 flex-1">
        <div className="flex items-center justify-between pt-[max(8px,env(safe-area-inset-top))] pr-4 pl-5 md:absolute md:top-5.5 md:right-8 md:z-10 md:p-0 lg:top-8 lg:right-12">
          <Link href="/" className="font-serif text-[20px] leading-11 font-medium md:hidden">
            newb
          </Link>
          <ModeToggle />
        </div>
        {/* 넓은 모니터에서 무한히 늘어나지 않도록 최대 폭. 위키는 목차 칸이 메뉴에 붙어야 해서 본문 쪽에서 따로 막는다 */}
        <main className={clsx("w-full", !wiki && "mx-auto max-w-[1480px]")}>{children}</main>
      </div>
      <BottomTabs />
    </div>
  );
}
