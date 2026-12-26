"use client";

import Link from "next/link";
import clsx from "clsx";
import { ChevronRight } from "lucide-react";
import { EmptyState, Group, listClass, Pill, rowClass, smallClass } from "@/components/ui";
import { useTitleOf, useWikiPages } from "@/components/workspace/hooks";
import { plainText } from "@/lib/markdownText";
import { CHECK_KINDS, checksOf, type CheckKind } from "@/lib/wikiChecks";
import { orderedPages } from "./structure";

export const checkTone: Record<CheckKind, "danger" | "warn" | undefined> = { 충돌: "danger", 빈칸: "warn", 질문: undefined };
const meaning: Record<CheckKind, string> = { 충돌: "자료끼리 내용이 다름", 빈칸: "자료나 기준이 없음", 질문: "담당자에게 물어볼 것" };

/** 모든 글의 "확인할 것"을 종류별로 모은 화면. 글에서 지우면 여기서도 사라진다 */
export function WikiChecks() {
  const titleOf = useTitleOf();
  const all = orderedPages(useWikiPages()).flatMap(({ page }) => checksOf(page).map((c) => ({ ...c, page })));
  if (all.length === 0) return <EmptyState title="확인할 것이 없어요">글의 &quot;확인할 것&quot;에 적은 내용이 여기에 모여요.</EmptyState>;
  return (
    <div className="flex max-w-[760px] flex-col gap-7">
      {CHECK_KINDS.map((kind) => {
        const rows = all.filter((c) => c.kind === kind);
        return (
          rows.length > 0 && (
            <Group
              key={kind}
              title={
                <span className="flex items-center gap-2">
                  <Pill tone={checkTone[kind]}>
                    {kind} {rows.length}
                  </Pill>
                  {meaning[kind]}
                </span>
              }
            >
              <ul className={listClass}>
                {rows.map((c, i) => (
                  <li key={i}>
                    <Link href={`/wiki/${c.page.slug}`} className={rowClass}>
                      <span className="min-w-0 flex-1">
                        <span className={clsx(smallClass, "block")}>{c.page.title}</span>
                        {plainText(c.text, titleOf)}
                      </span>
                      <ChevronRight aria-hidden className="size-5 shrink-0 text-muted" strokeWidth={1.6} />
                    </Link>
                  </li>
                ))}
              </ul>
            </Group>
          )
        );
      })}
    </div>
  );
}
