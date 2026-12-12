"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { Group } from "@/components/ui";

/** 문서 오른쪽 칸의 한 줄 */
export const asideRow = "flex min-h-10 items-center gap-2 rounded-[10px] px-2.5 py-1.5 text-[15px] leading-snug hover:bg-sunken";

/** 오른쪽 '이 페이지에서' 목차 — 스크롤 위치에 따라 현재 절을 강조 */
export function OnThisPage({ headings }: { headings: { id: string; text: string }[] }) {
  const [active, setActive] = useState<string | null>(headings[0]?.id ?? null);

  useEffect(() => {
    const els = headings.map((h) => document.getElementById(h.id)).filter((el): el is HTMLElement => !!el);
    if (els.length === 0) return;
    const visible = new Map<string, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.set(e.target.id, e.boundingClientRect.top);
          else visible.delete(e.target.id);
        }
        if (visible.size) setActive([...visible.entries()].sort((a, b) => a[1] - b[1])[0][0]);
      },
      { rootMargin: "0px 0px -70% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [headings]);

  if (headings.length === 0) return null;

  return (
    <Group title="이 페이지에서">
      <ul className="-mx-2.5">
        {headings.map((h) => (
          <li key={h.id}>
            <a href={`#${h.id}`} aria-current={active === h.id ? "location" : undefined} className={clsx(asideRow, "aria-[current]:font-semibold")}>
              {h.text}
            </a>
          </li>
        ))}
      </ul>
    </Group>
  );
}
