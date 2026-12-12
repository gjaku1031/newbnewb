"use client";

import clsx from "clsx";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { isPlainClick, useTrail } from "@/lib/trail";

/** 들어온 곳의 이름. 여기 없으면(문서·질문 하나) '뒤로' */
const PLACES: Record<string, string> = {
  "/": "오늘",
  "/tasks": "작업",
  "/wiki": "위키",
  "/wiki/cautions": "주의할 점",
  "/memos": "메모",
  "/questions": "질문 기록",
  "/reschedule": "재배치 제안",
  "/settings": "설정",
};

/** 상세 화면 위의 뒤로 버튼: 들어온 곳으로 간다. 주소로 바로 열었으면 윗단계(href)로 */
export function BackLink({ href, className }: { href: "/wiki" | "/questions"; className?: string }) {
  const { at, from } = useTrail();
  const inside = at > 0 && from !== null;
  return (
    <Link
      href={href}
      onClick={(e) => {
        if (!inside || !isPlainClick(e)) return;
        e.preventDefault();
        window.history.back();
      }}
      className={clsx("-ml-1.5 inline-flex min-h-11 items-center gap-1 rounded-[10px] px-1.5 hover:bg-sunken", className)}
    >
      <ChevronLeft aria-hidden className="size-[18px]" strokeWidth={1.6} />
      {inside ? (PLACES[from.split("?")[0]] ?? "뒤로") : PLACES[href]}
    </Link>
  );
}
