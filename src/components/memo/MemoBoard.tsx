"use client";

import Link from "next/link";
import clsx from "clsx";
import { BookOpen, CalendarPlus, Hourglass, ListPlus, Loader2, RotateCcw, Trash2, type LucideIcon } from "lucide-react";
import type { Memo, MemoAction, MemoActionKind } from "@/lib/memoTypes";
import { fmt } from "@/lib/date";
import { toShown } from "@/lib/listText";
import { ItemLink } from "@/components/item/ItemPeek";
import { Button, EmptyState, IconButton, smallClass } from "@/components/ui";
import { MemoNotice, useRunnerNotice } from "./MemoNotice";
import { deleteMemo, retryMemo, useMemos } from "./store";

const ACTION_ICON: Record<MemoActionKind, LucideIcon> = {
  create_event: CalendarPlus,
  create_task: ListPlus,
  update_wiki: BookOpen,
};

function ActionRow({ a }: { a: MemoAction }) {
  const Icon = ACTION_ICON[a.kind];
  const row = "flex min-h-11 items-start gap-2.5 rounded-[10px] px-2.5 py-2 text-[15px] [a&]:hover:bg-sunken";
  const inner = (
    <>
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-muted" strokeWidth={1.6} />
      <span className="min-w-0 flex-1">{a.label}</span>
    </>
  );
  // 항목으로 가는 링크는 사이드 패널로 연다 (저장된 예전 주소 /items/… 도 그대로 처리)
  const itemId = a.href?.match(/^\/items\/([^/?#]+)$/)?.[1];
  if (itemId)
    return (
      <ItemLink id={decodeURIComponent(itemId)} className={row}>
        {inner}
      </ItemLink>
    );
  if (a.href)
    return (
      <Link href={a.href} className={row}>
        {inner}
      </Link>
    );
  return <div className={row}>{inner}</div>;
}

function Result({ memo }: { memo: Memo }) {
  const { working } = useRunnerNotice();
  if (memo.status === "failed")
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="text-danger">정리하지 못했어요</p>
        <Button size="sm" onClick={() => retryMemo(memo.id)}>
          <RotateCcw /> 다시 정리
        </Button>
      </div>
    );
  if (memo.status === "processing" || !memo.result)
    return (
      <p role="status" className="flex items-center gap-2.5 text-muted">
        {working ? <Loader2 aria-hidden className="size-5 motion-safe:animate-spin" strokeWidth={1.6} /> : <Hourglass aria-hidden className="size-5" strokeWidth={1.6} />}
        {working ? "정리 중" : "나중에 정리돼요"}
      </p>
    );
  const { cleaned, actions } = memo.result;
  return (
    <>
      <p className="leading-[1.7] whitespace-pre-wrap">{toShown(cleaned)}</p>
      {actions.length > 0 ? (
        <ul className="-mx-2.5 mt-2">
          {actions.map((a, i) => (
            <li key={i}>
              <ActionRow a={a} />
            </li>
          ))}
        </ul>
      ) : (
        <p className={clsx(smallClass, "mt-2")}>따로 만든 것은 없어요</p>
      )}
    </>
  );
}

/** 왼쪽은 내가 쓴 그대로, 오른쪽은 Claude가 정리한 것 (폰에서는 위아래) */
function MemoCard({ memo }: { memo: Memo }) {
  const top = "flex min-h-8 items-center text-[14px] text-muted";
  return (
    <article className="grid overflow-hidden rounded-card border border-line bg-surface lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
      <div className="bg-sunken/55 px-4.5 py-4 max-lg:border-b max-lg:border-line lg:border-r lg:border-line">
        <div className={top}>
          <span className="flex-1 tabular">{fmt(memo.createdAt, "M/d (EEE) HH:mm")}</span>
          <IconButton label="메모 삭제" onClick={() => deleteMemo(memo.id)} className="-my-2 -mr-2">
            <Trash2 />
          </IconButton>
        </div>
        <p className="leading-[1.7] whitespace-pre-wrap">{toShown(memo.text)}</p>
      </div>
      <div className="px-4.5 py-4">
        <div className={top}>Claude 정리</div>
        <Result memo={memo} />
      </div>
    </article>
  );
}

export function MemoBoard() {
  const memos = useMemos();
  return (
    <div className="flex flex-col gap-6">
      <MemoNotice />
      {memos.length === 0 && <EmptyState title="아직 메모가 없어요" />}
      <div className="flex flex-col gap-4">
        {memos.map((m) => (
          <MemoCard key={m.id} memo={m} />
        ))}
      </div>
    </div>
  );
}
