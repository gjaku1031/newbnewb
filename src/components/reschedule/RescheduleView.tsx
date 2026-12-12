"use client";

import { useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { addDays, parseISO } from "date-fns";
import { ArrowRight, Check } from "lucide-react";
import type { RescheduleItem, RescheduleProposal } from "@/lib/types";
import { CopyButton } from "@/components/CopyButton";
import { Button, buttonClass, Card, EmptyState, Group, KindTag, Note, PriorityBadge, Seg, smallClass } from "@/components/ui";
import { fmt } from "@/lib/date";
import { useItems } from "@/lib/itemStore";
import { useClaudeEnabled, useReschedule } from "@/components/workspace/hooks";
import { mutate, refresh } from "@/components/workspace/store";
import * as actions from "@/lib/api";
import { displayKind } from "@/lib/items";
import { TODAY } from "@/lib/today";
import { ItemLink } from "@/components/item/ItemPeek";

/** Claude Desktop에 붙여 넣을 말 (제안 id로 newb에서 불러오게) */
const claudePrompt = (id: string) => `newb의 재배치 제안(${id})을 불러와서 같이 상의하자. 옮기려는 항목마다 괜찮은지 봐줘.`;

export function RescheduleView() {
  const p = useReschedule();
  if (!p || p.appliedAt) return <NoProposal applied={p ?? null} />;
  return <Proposal key={p.id} p={p} />;
}

/** 제안이 없을 때: 지금 일정을 Claude가 다시 살펴보게 (아침 브리핑과 함께 만든다) */
function NoProposal({ applied }: { applied: RescheduleProposal | null }) {
  const claude = useClaudeEnabled();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const check = async () => {
    setBusy(true);
    setMessage(null);
    const r = await actions.generateBriefingNow();
    await refresh();
    setBusy(false);
    setMessage(r.ok ? (r.rescheduled ? null : "지금은 옮길 일이 없어요.") : r.error);
  };
  return (
    <div className="flex flex-col gap-7">
      <EmptyState title="지금은 재배치 제안이 없어요">
        <p>아침 브리핑을 만들 때 앞으로 7일에 일이 몰려 있으면 Claude가 제안해요.</p>
        <Button size="sm" onClick={check} disabled={busy || !claude} className="mt-3">
          {busy ? "살펴보는 중… (1분 정도)" : "지금 살펴보기"}
        </Button>
        {!claude && <p className="mt-2 text-danger">아직 Claude가 살펴볼 수 없어요. 준비 중이에요.</p>}
        {message && (
          <p role="status" className="mt-2">
            {message}
          </p>
        )}
      </EmptyState>
      {applied && <Proposal key={applied.id} p={applied} />}
    </div>
  );
}

function Proposal({ p }: { p: RescheduleProposal }) {
  const [decisions, setDecisions] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(p.items.map((it) => [it.itemId, p.appliedAt ? !!it.accepted : true])),
  );
  const [applying, setApplying] = useState(false);
  const applied = !!p.appliedAt;

  const apply = async () => {
    setApplying(true);
    const accepted = p.items.filter((it) => decisions[it.itemId]).map((it) => it.itemId);
    await mutate(null, () => actions.applyReschedule(p.id, accepted));
    await refresh();
    setApplying(false);
  };

  const acceptedCount = Object.values(decisions).filter(Boolean).length;

  return (
    <div className="grid gap-x-9 gap-y-7 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
      <div className="flex min-w-0 flex-col gap-5">
        <div>
          <p className={clsx(smallClass, "tabular")}>
            {fmt(p.createdAt, "M월 d일 (EEE) HH:mm")} · 변경 {p.items.length}건 제안
          </p>
          <p className="mt-1 font-serif text-[18px]">{p.summary}</p>
        </div>

        {applied && (
          <Note
            tone="ok"
            icon={Check}
            title={`${acceptedCount}건 반영`}
            right={
              <Link href="/tasks" className={clsx(buttonClass({ variant: "ghost", size: "sm" }), "-my-2 -mr-2")}>
                캘린더 보기
              </Link>
            }
          />
        )}

        <ul className="flex flex-col gap-2.5">
          {p.items.map((it) => (
            <ItemRow
              key={it.itemId}
              it={it}
              accepted={decisions[it.itemId]}
              disabled={applied}
              onChange={(v) => setDecisions((d) => ({ ...d, [it.itemId]: v }))}
            />
          ))}
        </ul>

        {/* 폰은 아래 탭 위, 넓은 화면은 빠른 메모 버튼과 겹치지 않는 높이에 붙는다 */}
        <div className="sticky bottom-[calc(76px+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2.5 rounded-card border border-line-strong bg-surface px-4.5 py-3 max-md:pr-18 md:bottom-4 md:max-xl:mr-18">
          <span className="flex-1 whitespace-nowrap text-muted">
            <span className="font-semibold text-ink tabular">{acceptedCount}</span> / {p.items.length}건 수락
          </span>
          <Link href="/tasks" className={buttonClass({ variant: "ghost", size: "sm" })}>
            나중에
          </Link>
          <Button size="sm" variant="primary" disabled={applied || applying || acceptedCount === 0} onClick={apply} className="max-md:w-full">
            {applied ? "반영 완료" : "선택한 변경 캘린더에 반영"}
          </Button>
        </div>
      </div>

      <aside className="flex flex-col gap-7">
        <LoadPreview p={p} decisions={decisions} />
        <Group title="Claude Desktop에서 이어서 상의하기">
          <Card className="flex flex-col items-start gap-3 px-5 py-4.5">
            <p>{claudePrompt(p.id)}</p>
            <CopyButton text={claudePrompt(p.id)} label="예시 문장 복사" />
          </Card>
        </Group>
      </aside>
    </div>
  );
}

function ItemRow({
  it,
  accepted,
  disabled,
  onChange,
}: {
  it: RescheduleItem;
  accepted: boolean;
  disabled: boolean;
  onChange: (v: boolean) => void;
}) {
  const items = useItems();
  const q = items.find((i) => i.id === it.itemId);
  if (!q) return null;
  const label = "text-[14px] text-muted";
  return (
    <li className={clsx("flex flex-col gap-3 rounded-card border bg-surface px-5 py-4.5", accepted ? "border-line" : "border-dashed border-line-strong")}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 max-md:basis-full">
          <div className="mb-1 flex items-center gap-2.5">
            {q.priority && <PriorityBadge p={q.priority} />}
            <KindTag kind={displayKind(q)} />
          </div>
          <ItemLink id={q.id} className="font-semibold underline-offset-3 hover:underline">
            {q.title}
          </ItemLink>
        </div>
        <Seg
          label={`${q.title} 변경`}
          options={[
            ["yes", "수락"],
            ["no", "그대로 두기"],
          ]}
          value={accepted ? "yes" : "no"}
          onChange={(v) => onChange(v === "yes")}
          disabled={disabled}
          className="max-md:grid max-md:w-full"
        />
      </div>

      <div className={clsx("flex flex-wrap items-center gap-x-6 gap-y-2", !accepted && "text-muted")}>
        <div className="flex items-center gap-2 tabular">
          <span className={label}>날짜</span>
          <span className="text-muted line-through">{it.fromDate ? fmt(it.fromDate, "M/d (EEE)") : "미배치"}</span>
          <ArrowRight aria-label="에서" className="size-4 text-muted" strokeWidth={1.6} />
          <span className="font-semibold">{fmt(it.toDate, "M/d (EEE)")}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className={label}>우선순위</span>
          {it.fromPriority !== it.toPriority ? (
            <>
              <PriorityBadge p={it.fromPriority} />
              <ArrowRight aria-label="에서" className="size-4 text-muted" strokeWidth={1.6} />
              <PriorityBadge p={it.toPriority} />
            </>
          ) : (
            <span className="text-muted">변경 없음 ({it.toPriority})</span>
          )}
        </div>
        {q.due && (
          <div className="flex items-center gap-2 tabular">
            <span className={label}>마감</span>
            {fmt(q.due, "M/d (EEE)")}
          </div>
        )}
      </div>

      <p className="text-[15px] text-muted">{it.reason}</p>
    </li>
  );
}

/** 날짜별 배치된 할 일 수 — 변경 전/후 비교 */
function LoadPreview({ p, decisions }: { p: RescheduleProposal; decisions: Record<string, boolean> }) {
  const items = useItems();
  const days = Array.from({ length: 8 }, (_, i) => fmt(addDays(parseISO(TODAY), i), "yyyy-MM-dd"));
  const active = items.filter((q) => q.kind === "task" && q.status !== "done");

  const countFor = (day: string, after: boolean) =>
    active.filter((q) => {
      const it = p.items.find((x) => x.itemId === q.id);
      const date = after && it && decisions[q.id] ? it.toDate : q.start?.slice(0, 10);
      return date === day;
    }).length;

  const rows = days.map((d) => ({ d, before: countFor(d, false), after: countFor(d, true) }));
  const max = Math.max(1, ...rows.flatMap((r) => [r.before, r.after]));

  const key = "flex items-center gap-1.5 before:size-2.5 before:rounded-[3px]";
  return (
    <Group
      title="날짜별 할 일 수"
      right={
        <span aria-hidden className={clsx(smallClass, "flex gap-3")}>
          <span className={clsx(key, "before:bg-line-strong")}>지금</span>
          <span className={clsx(key, "before:bg-accent")}>반영 후</span>
        </span>
      }
    >
      <Card className="px-4 pt-5 pb-3.5">
        <ul className="flex items-end justify-between gap-1">
          {rows.map(({ d, before, after }) => (
            <li key={d} className="flex flex-1 flex-col items-center gap-1.5">
              <span aria-hidden className="flex h-[92px] w-full items-end justify-center gap-[3px]">
                <span className="w-2.5 rounded-t-[3px] bg-line-strong" style={{ height: `${(before / max) * 100}%`, minHeight: before ? 4 : 0 }} title={`지금 ${before}개`} />
                <span className="w-2.5 rounded-t-[3px] bg-accent" style={{ height: `${(after / max) * 100}%`, minHeight: after ? 4 : 0 }} title={`반영 후 ${after}개`} />
              </span>
              <span className={clsx("text-[13px] tabular", d === TODAY ? "font-semibold text-accent-ink" : "text-muted")}>{fmt(d, "dEEEEE")}</span>
              <span className="sr-only">
                지금 {before}개, 반영 후 {after}개
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </Group>
  );
}
