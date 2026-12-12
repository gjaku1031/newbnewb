"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext } from "react";
import type { Role } from "@/lib/role";
import { segClass, segItemClass } from "./ui";

/** 지금 로그인한 사람의 권한 (WorkspaceGate가 채운다) */
export const RoleContext = createContext<Role | null>(null);

export const isStudyPath = (pathname: string) => pathname === "/study" || pathname.startsWith("/study/");

/**
 * 오른쪽 위 '일 / 공부' 전환. 주인에게만 그려진다 — 공부만 하는 사람에게는 아무것도 나오지 않는다.
 * 오갈 때마다 뒤로 가기가 쌓이지 않게 지금 화면을 바꿔 끼운다. before: 떠나기 전에 정리할 것
 */
export function ModeToggle({ before }: { before?: () => Promise<void> }) {
  const router = useRouter();
  const role = useContext(RoleContext);
  const studying = isStudyPath(usePathname() ?? "/");
  if (role !== "owner") return null;
  return (
    <div role="group" aria-label="일과 공부 전환" className={segClass}>
      {[
        { href: "/", label: "일", on: !studying },
        { href: "/study", label: "공부", on: studying },
      ].map(({ href, label, on }) => (
        <Link
          key={href}
          href={href}
          prefetch={false}
          replace
          onClick={(e) => {
            if (!before || on || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            void before().then(() => router.replace(href));
          }}
          aria-current={on ? "true" : undefined}
          // 보이는 높이는 36px, 누르는 자리는 52px
          className={`${segItemClass(on)} relative min-h-9 min-w-14 after:absolute after:inset-x-0 after:-inset-y-2`}
        >
          {label}
        </Link>
      ))}
    </div>
  );
}
