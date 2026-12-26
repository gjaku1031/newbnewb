"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { Bell, BookOpen, ListTodo, NotebookPen, SlidersHorizontal } from "lucide-react";
import { useAlerts } from "@/lib/kakaoStore";
import { waitingAlerts } from "@/lib/kakaoTypes";
import { Badge, SideMenu, TopBar, type Place } from "./SideMenu";

const PLACES = [
  { href: "/tasks", label: "업무", icon: ListTodo },
  { href: "/alerts", label: "알림", icon: Bell },
  { href: "/wiki", label: "위키", icon: BookOpen },
  { href: "/memos", label: "메모", icon: NotebookPen },
  { href: "/settings", label: "설정", icon: SlidersHorizontal },
];

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + "/");

const BottomTabs = ({ places }: { places: Place[] }) => (
  <nav aria-label="메뉴" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-bg px-2 pt-1.5 pb-[max(8px,env(safe-area-inset-bottom))] md:hidden">
    {places.map(({ href, label, icon: Icon, active, count = 0 }) => (
      <Link key={href} href={href} aria-current={active ? "page" : undefined} className="relative flex min-h-13.5 flex-col items-center justify-center gap-[3px] rounded-xl text-[13px] text-muted aria-[current]:font-semibold aria-[current]:text-ink aria-[current]:[&_svg]:text-accent">
        <Icon aria-hidden className="size-5" strokeWidth={1.6} />
        {label}
        <Badge n={count} className="absolute top-0 left-[calc(50%+4px)]" />
      </Link>
    ))}
  </nav>
);

/** 화면의 틀: 넓으면 왼쪽 메뉴, 폰이면 아래 탭. 일 / 공부 전환은 메뉴 접기 바로 위, 폰이면 오른쪽 위 (공부 화면도 같다) */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const waiting = waitingAlerts(useAlerts());
  const places = PLACES.map((p) => ({ ...p, active: isActive(pathname, p.href), count: p.href === "/alerts" ? waiting : 0 }));

  return (
    <div className="flex min-h-dvh">
      <SideMenu label="메뉴" places={places} />
      <div className="min-w-0 flex-1">
        <TopBar home="/tasks" />
        {/* 넓은 모니터에서 무한히 늘어나지 않도록 최대 폭. 위키는 목차 칸이 메뉴에 붙어야 해서 본문 쪽에서 따로 막는다 */}
        <main className={clsx("w-full", !isActive(pathname, "/wiki") && "mx-auto max-w-[1480px]")}>{children}</main>
      </div>
      <BottomTabs places={places} />
    </div>
  );
}
