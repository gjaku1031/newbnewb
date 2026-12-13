"use client";

import { useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Check, CircleCheck, ListChecks, ShieldAlert } from "lucide-react";
import { parseISO, isWithinInterval, startOfWeek, endOfWeek } from "date-fns";
import { buttonClass, Card, dotsClass, Group, ItemTagChip, KindTag, listClass, PageBody, Pill, PriorityBadge, ProgressBar, rowClass, smallClass } from "@/components/ui";
import { toast } from "@/components/Toast";
import { ReviewDoneButton } from "@/components/ReviewDoneButton";
import { byPriority, displayKind, progress, startDay } from "@/lib/items";
import { dueLabel, dueTone, fmt, today } from "@/lib/date";
import { updateItem, useItems, useTags } from "@/lib/itemStore";
import { cautionsFor, useCautions } from "@/lib/cautionStore";
import { TODAY, NOW } from "@/lib/today";
import { useBriefing, useQuestions, useWikiPages } from "@/components/workspace/hooks";
import type { EveningBriefing, Item, ItemStatus, QuestionRecord } from "@/lib/types";
import { ItemLink } from "@/components/item/ItemPeek";
import { BriefingLine } from "./BriefingLine";

/** 오늘 할 일: 오늘 배치됐거나 마감이 오늘까지인 미완료 할 일 (기다리는 중 제외). ticked: 여기서 방금 끝낸 것은 그어진 채 남긴다 */
function todayTasks(items: Item[], ticked: ReadonlyMap<string, unknown>): Item[] {
  return items
    .filter(
      (i) =>
        i.kind === "task" &&
        (i.status !== "done" || ticked.has(i.id)) &&
        i.status !== "waiting" &&
        (startDay(i) === TODAY || (i.due !== undefined && i.due <= TODAY)),
    )
    .sort(byPriority);
}

function weekStats(items: Item[]) {
  const t = today();
  const range = { start: startOfWeek(t, { weekStartsOn: 1 }), end: endOfWeek(t, { weekStartsOn: 1 }) };
  const thisWeek = items.filter((i) => i.kind === "task" && i.due && isWithinInterval(parseISO(i.due), range));
  const avg = Math.round(thisWeek.reduce((s, i) => s + (progress(i) ?? 0), 0) / Math.max(1, thisWeek.length));
  const done = thisWeek.filter((i) => i.status === "done").length;
  return { avg, done, total: thisWeek.length };
}

/** 알아올 것: 열린 질문의 알아올 것 + 기다리는 중인 할 일 (같은 항목에 열린 질문이 있으면 질문 쪽만) */
function toFind(items: Item[], questions: QuestionRecord[]) {
  const fromQuestions = questions.flatMap((q) =>
    q.status === "open"
      ? q.missing
          .filter((m) => !m.done)
          .map((m) => ({
            key: `${q.id}-${m.what}`,
            href: `/questions/${q.id}`,
            label: m.kind === "ask_person" ? `${m.target}께 묻기` : `${m.target ?? "문서"}에서 찾기`,
            text: m.what,
            waiting: false,
            itemId: undefined as string | undefined,
          }))
      : [],
  );
  const covered = new Set(questions.filter((q) => q.status === "open" && q.itemId).map((q) => q.itemId));
  const fromWaiting = items
    .filter((i) => i.status === "waiting" && i.waitingFor && !covered.has(i.id))
    .map((i) => ({ key: i.id, href: "", itemId: i.id, label: "기다리는 중", text: `${i.title} — ${i.waitingFor}`, waiting: true }));
  return [...fromQuestions, ...fromWaiting];
}

/** 시작과 끝 시각 "09:30–12:00" */
const hours = (i: Item) => `${(i.start ?? "").slice(11, 16)}–${(i.end ?? i.start ?? "").slice(11, 16)}`;

export function Dashboard() {
  const items = useItems();
  const questions = useQuestions();
  const wikiPages = useWikiPages();
  const briefing = useBriefing();
  // 오늘 만든 브리핑만 (지난 날 것은 보여주지 않음)
  const morning = briefing.morning?.date === TODAY ? briefing.morning : null;
  /** 여기서 끝낸 할 일 → 끝내기 전의 진행 상태 (되돌리기용) */
  const [ticked, setTicked] = useState<ReadonlyMap<string, ItemStatus>>(new Map());

  const tasks = todayTasks(items, ticked);
  const left = tasks.filter((i) => i.status !== "done").length;
  const stats = weekStats(items);
  const findList = toFind(items, questions);
  const events = items.filter((i) => i.kind === "event" && startDay(i) === TODAY && !i.allDay).sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
  const reviews = (morning?.reviews ?? []).flatMap((r) => {
    const page = wikiPages.find((p) => p.slug === r.slug);
    return page ? [{ ...r, page }] : [];
  });
  const headsUp = morning?.heads_up ?? [];

  const tick = (item: Item) => {
    const setStatus = (status: ItemStatus) => updateItem(item.id, (i) => ({ ...i, status }));
    const before = ticked.get(item.id) ?? "todo";
    if (item.status === "done") return setStatus(before);
    const was = item.status ?? "todo";
    setTicked((m) => new Map(m).set(item.id, was));
    setStatus("done");
    toast("완료했어요", { label: "되돌리기", onClick: () => setStatus(was) });
  };

  return (
    <>
      <header className="flex flex-col gap-6 px-5 pt-3.5 pb-6 md:px-8 md:pt-9 lg:grid lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:items-end lg:gap-9 lg:px-12 lg:pt-10">
        <div>
          <h1 className="text-[28px] md:pr-[150px] md:text-[34px] lg:pr-0">{fmt(TODAY, "M월 d일 EEEE")}</h1>
          <BriefingLine morning={morning} />
        </div>
        <div className="flex flex-col gap-2">
          <p className="flex items-baseline gap-2 font-serif text-[18px]">
            <span className="text-[34px] leading-tight">
              {stats.done} / {stats.total}
            </span>
            이번 주 완료
            <span className="ml-auto font-sans text-[14px] text-muted">성취율 {stats.avg}%</span>
          </p>
          <ProgressBar value={stats.avg} />
        </div>
      </header>

      <PageBody className="flex flex-col gap-7 lg:grid lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:items-start lg:gap-9">
        {/* 좁은 화면에서는 두 칸이 한 줄로 이어지고, 어제 정리가 맨 아래로 간다 */}
        <div className="contents lg:flex lg:flex-col lg:gap-7">
          <Group title="오늘 할 일" right={<span className={smallClass}>{left}개 남음</span>}>
            <ol className={listClass}>
              {tasks.length === 0 && <li className={clsx(rowClass, "text-muted")}>오늘 할 일이 없어요</li>}
              {tasks.map((item) => (
                <TaskRow key={item.id} item={item} onTick={() => tick(item)} />
              ))}
            </ol>
          </Group>

          <Group
            title="오늘 일정"
            right={
              <Link href="/tasks" className={clsx(buttonClass({ variant: "ghost", size: "sm" }), "-my-2.5")}>
                작업 보기
              </Link>
            }
          >
            <ul className={listClass}>
              {events.length === 0 && <li className={clsx(rowClass, "text-muted")}>없음</li>}
              {events.map((e) => {
                const now = NOW.slice(11, 16);
                const start = (e.start ?? "").slice(11, 16);
                const end = (e.end ?? e.start ?? "").slice(11, 16);
                return (
                  <li key={e.id}>
                    <ItemLink id={e.id} className={clsx(rowClass, end <= now && "text-muted")}>
                      <span className="w-[98px] shrink-0 text-[15px] text-muted tabular">{hours(e)}</span>
                      <span className="min-w-0 flex-1 font-medium">{e.title}</span>
                      {e.location && <span className={smallClass}>{e.location}</span>}
                      {start <= now && now < end && <Pill tone="accent">지금</Pill>}
                    </ItemLink>
                  </li>
                );
              })}
            </ul>
          </Group>

          {briefing.evening && <Yesterday y={briefing.evening} />}
        </div>

        <div className="contents lg:flex lg:flex-col lg:gap-7">
          <Group title="미리 알아두기">
            <Card className="px-5 py-4.5">
              {headsUp.length === 0 ? (
                <p className="text-muted">아직 없어요</p>
              ) : (
                <ul className={dotsClass}>
                  {headsUp.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              )}
            </Card>
          </Group>

          <Group title="알아올 것" right={<span className={smallClass}>{findList.length}</span>}>
            <ul className={listClass}>
              {findList.length === 0 && <li className={clsx(rowClass, "text-muted")}>없음</li>}
              {findList.map((f) => {
                const body = (
                  <span className="min-w-0 flex-1">
                    <span className={clsx(smallClass, "block")}>{f.label}</span>
                    {f.text}
                  </span>
                );
                return (
                  <li key={f.key}>
                    {f.itemId ? (
                      <ItemLink id={f.itemId} className={rowClass}>
                        {body}
                      </ItemLink>
                    ) : (
                      <Link href={f.href} className={rowClass}>
                        {body}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </Group>

          <Group title="오늘 복습할 위키">
            <ul className={listClass}>
              {reviews.length === 0 && <li className={clsx(rowClass, "text-muted")}>오늘은 없어요</li>}
              {reviews.map((r) => (
                <li key={r.slug} className={rowClass}>
                  <Link href={`/wiki/${r.slug}`} className="min-w-0 flex-1">
                    {r.page.title}
                    <span className={clsx(smallClass, "block")}>
                      {r.page.review.intervalDays}일마다 · {r.reason}
                    </span>
                  </Link>
                  <ReviewDoneButton slug={r.slug} />
                </li>
              ))}
            </ul>
          </Group>
        </div>
      </PageBody>
    </>
  );
}

/** 오늘 할 일 한 줄. 단순 작업은 동그라미를 누르면 바로 끝나고, 다시 누르면 되돌아간다 */
function TaskRow({ item, onTick }: { item: Item; onTick: () => void }) {
  const tags = useTags();
  const warnings = cautionsFor(useCautions(), item).length;
  const kind = displayKind(item);
  const done = item.status === "done";
  const next = item.subItems.find((s) => !s.done);
  const tone = item.due && !done ? dueTone(item.due) : "muted";
  return (
    <li className="flex items-start gap-1 py-2 pr-2.5 pl-1.5">
      {kind === "task" ? (
        <span aria-hidden className="grid size-11 shrink-0 place-items-center text-(--kind-task)">
          <ListChecks className="size-[15px]" strokeWidth={2.6} />
        </span>
      ) : (
        <button type="button" role="checkbox" aria-checked={done} aria-label={`${item.title} 완료`} onClick={onTick} className="group grid size-11 shrink-0 place-items-center rounded-xl">
          <span
            className={clsx(
              "grid size-6 place-items-center rounded-full border-[1.6px]",
              done ? "border-accent bg-accent text-[#141413]" : "border-muted text-transparent group-hover:text-muted",
            )}
          >
            <Check className="size-[15px]" strokeWidth={2.6} />
          </span>
        </button>
      )}
      <ItemLink id={item.id} className="flex min-w-0 flex-1 flex-col gap-[5px] rounded-xl py-2 pr-2 pl-1 hover:bg-sunken">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {item.priority && <PriorityBadge p={item.priority} />}
          <KindTag kind={kind} />
          {item.tags.map((id) => {
            const tag = tags.find((t) => t.id === id);
            return tag && <ItemTagChip key={id} label={tag.label} color={tag.color} />;
          })}
          {warnings > 0 && (
            <span className="inline-flex items-center gap-1.5 text-[14px] text-warn">
              <ShieldAlert aria-hidden className="size-4" strokeWidth={1.6} />
              주의 {warnings}
            </span>
          )}
        </span>
        <span className={clsx("text-[1.06em] leading-snug font-medium", done && "text-muted line-through decoration-1")}>{item.title}</span>
        <span className="flex flex-wrap gap-x-3 gap-y-1 text-[14px] text-muted">
          {item.start && startDay(item) === TODAY && !item.allDay && <span>{hours(item)}</span>}
          {item.due && <span className={clsx(tone === "danger" && "font-semibold text-danger", tone === "warn" && "font-semibold text-warn")}>마감 {dueLabel(item.due)}</span>}
          {item.from && <span>{item.from}</span>}
        </span>
        {kind === "task" && (
          <span className="flex items-center gap-2.5 text-[14px] whitespace-nowrap text-muted tabular">
            <ProgressBar value={progress(item) ?? 0} className="max-w-[260px]" />
            {item.subItems.filter((s) => s.done).length}/{item.subItems.length}
          </span>
        )}
        {next && <span className="text-[14px] text-muted">다음: {next.title}</span>}
      </ItemLink>
    </li>
  );
}

/** 어제 정리 = 전날 저녁 브리핑. 빈 칸은 그리지 않는다 */
function Yesterday({ y }: { y: EveningBriefing }) {
  const items = useItems();
  const cautions = useCautions().filter((c) => c.createdAt === y.date);
  const wikiPages = useWikiPages();
  const itemOf = (id: string) => items.find((i) => i.id === id);
  const done = y.done.flatMap((id) => itemOf(id) ?? []);
  const progressed = y.progressed.flatMap((p) => {
    const item = itemOf(p.itemId);
    return item ? [{ ...p, item }] : [];
  });
  const wiki = [...y.wikiAdded.map((slug) => ({ slug, what: "새로 만듦" })), ...y.wikiUpdated.map((slug) => ({ slug, what: "고침" }))].flatMap((w) => {
    const page = wikiPages.find((p) => p.slug === w.slug);
    return page ? [{ ...w, page }] : [];
  });
  const link = "hover:underline underline-offset-3";
  return (
    <Group title={`어제 정리 · ${fmt(y.date, "M/d (EEE)")}`} className="max-lg:order-last">
      <Card className="grid gap-5.5 px-5 py-4.5 lg:grid-cols-2">
        <div className="flex flex-col gap-5">
          {done.length > 0 && (
            <Part title="완료한 일">
              <ul>
                {done.map((i) => (
                  <li key={i.id}>
                    <ItemLink id={i.id} className={clsx("flex min-h-9 items-center gap-2", link)}>
                      <CircleCheck aria-hidden className="size-[18px] shrink-0 text-ok" strokeWidth={1.6} />
                      {i.title}
                    </ItemLink>
                  </li>
                ))}
              </ul>
            </Part>
          )}
          {progressed.length > 0 && (
            <Part title="진척">
              <ul className="flex flex-col gap-2.5">
                {progressed.map((p) => (
                  <li key={p.itemId}>
                    <ItemLink id={p.itemId} className={clsx("block", link)}>
                      {p.item.title}
                    </ItemLink>
                    <span className="flex items-center gap-2.5 text-[14px] whitespace-nowrap text-muted tabular">
                      <ProgressBar value={p.to} />
                      {p.from}% → {p.to}%
                    </span>
                  </li>
                ))}
              </ul>
            </Part>
          )}
        </div>
        <div className="flex flex-col gap-5">
          {y.learned.length > 0 && (
            <Part title="배운 것">
              <ul className={dotsClass}>
                {y.learned.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </Part>
          )}
          {cautions.length > 0 && (
            <Part title="주의할 점">
              <ul className={dotsClass}>
                {cautions.map((c) => (
                  <li key={c.id}>
                    <Link href={`/wiki/cautions#${c.id}`} className={link}>
                      {c.point}
                    </Link>{" "}
                    {c.by && <span className={smallClass}>{c.by}</span>}
                  </li>
                ))}
              </ul>
            </Part>
          )}
          {wiki.length > 0 && (
            <Part title="위키">
              <ul className={dotsClass}>
                {wiki.map((w) => (
                  <li key={w.slug + w.what}>
                    <Link href={`/wiki/${w.slug}`} className={link}>
                      {w.page.title}
                    </Link>{" "}
                    <span className={smallClass}>{w.what}</span>
                  </li>
                ))}
              </ul>
            </Part>
          )}
        </div>
      </Card>
    </Group>
  );
}

const Part = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div>
    <h3 className="mb-1.5 text-[14px] font-medium text-muted">{title}</h3>
    {children}
  </div>
);
