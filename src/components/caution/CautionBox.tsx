"use client";

import Link from "next/link";
import clsx from "clsx";
import { ShieldAlert } from "lucide-react";
import type { Caution } from "@/lib/types";
import { buttonClass, dotsClass, Note, smallClass } from "@/components/ui";

/** 작업·위키 화면 위쪽에 띄우는 '주의할 점' 상자 */
export function CautionBox({ list }: { list: Caution[] }) {
  if (list.length === 0) return null;
  return (
    <Note
      tone="warn"
      icon={ShieldAlert}
      title={`주의할 점 ${list.length}`}
      right={
        <Link href="/wiki/cautions" className={clsx(buttonClass({ variant: "ghost", size: "sm" }), "-my-2 -mr-2")}>
          모두 보기
        </Link>
      }
    >
      <ul className={dotsClass}>
        {list.map((c) => (
          <li key={c.id}>
            <Link href={`/wiki/cautions#${c.id}`} className="underline-offset-3 hover:underline">
              {c.point}
            </Link>
            {c.wrong && <span className={clsx(smallClass, "block")}>{c.wrong}</span>}
          </li>
        ))}
      </ul>
    </Note>
  );
}
