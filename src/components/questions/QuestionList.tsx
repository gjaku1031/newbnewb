"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { ChevronRight, ListTodo } from "lucide-react";
import { EmptyState, listClass, rowClass, Seg, smallClass, VerdictBadge } from "@/components/ui";
import { fmt } from "@/lib/date";
import type { QuestionRecord, Verdict } from "@/lib/types";
import { useItems } from "@/lib/itemStore";
import { useQuestions } from "@/components/workspace/hooks";

type VerdictFilter = "all" | Verdict;
type StatusFilter = "all" | QuestionRecord["status"];

const VERDICTS: [VerdictFilter, string][] = [
  ["all", "전체"],
  ["NEED_INFO", "알아올 것 있음"],
  ["ANSWER_WITH_CAVEAT", "조건부"],
  ["ANSWER", "확답"],
];

const STATUSES: [StatusFilter, string][] = [
  ["all", "모든 상태"],
  ["open", "진행 중"],
  ["resolved", "해결됨"],
];

export function QuestionList() {
  const items: QuestionRecord[] = useQuestions();
  const allItems = useItems();
  const getItem = (id: string) => allItems.find((i) => i.id === id);
  const [verdict, setVerdict] = useState<VerdictFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");

  const filtered = useMemo(
    () =>
      items
        .filter((q) => verdict === "all" || q.verdict === verdict)
        .filter((q) => status === "all" || q.status === status)
        .sort((a, b) => b.askedAt.localeCompare(a.askedAt)),
    [items, verdict, status],
  );

  const count = (v: VerdictFilter) => (v === "all" ? items.length : items.filter((q) => q.verdict === v).length);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Seg
          label="답의 종류"
          className="max-md:grid max-md:w-full max-md:grid-flow-row max-md:grid-cols-2"
          options={VERDICTS.map(([v, label]) => [
            v,
            <>
              {label} <span className="font-normal text-muted tabular">{count(v)}</span>
            </>,
          ])}
          value={verdict}
          onChange={setVerdict}
        />
        <Seg label="상태" className="max-md:grid max-md:w-full" options={STATUSES} value={status} onChange={setStatus} />
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="조건에 맞는 질문이 없어요" />
      ) : (
        <ul className={listClass}>
          {filtered.map((q) => {
            const openMissing = q.missing.filter((m) => !m.done).length;
            const quest = q.itemId ? getItem(q.itemId) : undefined;
            return (
              <li key={q.id}>
                <Link href={`/questions/${q.id}`} className={clsx(rowClass, "py-3.5")}>
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className={clsx(smallClass, "flex flex-wrap items-center gap-x-2.5 gap-y-1 tabular")}>
                      <VerdictBadge v={q.verdict} />
                      확신도 {Math.round(q.confidence * 100)}%
                      <span className={clsx(q.status === "open" && "font-semibold text-accent-ink")}>{q.status === "open" ? "진행 중" : "해결됨"}</span>
                    </span>
                    <span className="font-medium">{q.question}</span>
                    <span className={clsx(smallClass, "flex flex-wrap gap-x-3.5 gap-y-0.5")}>
                      <span className="tabular">{fmt(q.askedAt, "M월 d일 (E) HH:mm")}</span>
                      {q.missing.length > 0 && <span className={clsx(openMissing > 0 && "text-accent-ink")}>알아올 것 {openMissing > 0 ? `${openMissing}개 남음` : "모두 완료"}</span>}
                      {quest && (
                        <span className="inline-flex items-center gap-1.5">
                          <ListTodo aria-hidden className="size-4 shrink-0" strokeWidth={1.6} />
                          {quest.title}
                        </span>
                      )}
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="size-5 shrink-0 text-muted" strokeWidth={1.6} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
