"use client";

import { useState } from "react";
import clsx from "clsx";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import type { Item } from "@/lib/types";
import { displayKind, PRIORITY_ORDER, progress, STATUSES, type Tag } from "@/lib/items";
import { fmt } from "@/lib/date";
import { Dropdown } from "@/components/Dropdown";
import { Due } from "@/components/item/fields";
import { PRIORITY_OPTIONS, STATUS_OPTIONS } from "@/components/item/options";
import { IconButton, ItemTagChip, KindTag, listClass, PriorityBadge, ProgressBar, rowClass, StatusBadge } from "@/components/ui";
import { usePhone } from "@/components/usePhone";
import { asCal, endDay, isMultiDay, isPlaced, shortDate, startDay } from "./model";

const COLUMNS = [
  ["title", "이름"],
  ["kind", "유형"],
  ["status", "진행"],
  ["priority", "우선순위"],
  ["date", "날짜"],
  ["due", "마감"],
  ["progress", "달성률"],
] as const;
type SortKey = (typeof COLUMNS)[number][0];

const KIND_ORDER = { event: 0, simple: 1, task: 2 } as const;

function dateText(item: Item) {
  if (!isPlaced(item)) return "미배치";
  const i = asCal(item);
  if (isMultiDay(i)) return `${shortDate(startDay(i))}–${shortDate(endDay(i))}`;
  const day = fmt(startDay(i), "M/d (EEE)");
  return i.allDay ? `${day} 종일` : `${day} ${i.start.slice(11, 16)}–${i.end.slice(11, 16)}`;
}

/** 표 보기 — 월별. 폰에서는 한 줄에 한 항목씩. 진행과 우선순위는 여기서 바로 바꾼다 */
export function TableView({
  items,
  tags,
  selection,
  onSelect,
  onUpdate,
  onCreate,
}: {
  items: Item[];
  tags: Tag[];
  selection: string | null;
  onSelect: (id: string) => void;
  onUpdate: (id: string, fn: (i: Item) => Item) => void;
  onCreate: () => void;
}) {
  const phone = usePhone();
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "date", dir: 1 });
  const turn = () => setSort((s) => ({ ...s, dir: s.dir === 1 ? -1 : 1 }));
  const Arrow = sort.dir === 1 ? ArrowUp : ArrowDown;

  const val = (i: Item, key: SortKey): string | number => {
    switch (key) {
      case "title":
        return i.title;
      case "kind":
        return KIND_ORDER[displayKind(i)];
      case "status":
        return i.status ? STATUSES.indexOf(i.status) : 99;
      case "priority":
        return i.priority ? PRIORITY_ORDER.indexOf(i.priority) : 99;
      case "date":
        return i.start ?? `9${i.due ?? ""}`;
      case "due":
        return i.due ?? "9";
      case "progress":
        return progress(i) ?? -1;
    }
  };

  const rows = [...items].sort((a, b) => {
    const x = val(a, sort.key);
    const y = val(b, sort.key);
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return c * sort.dir || (a.start ?? "").localeCompare(b.start ?? "");
  });

  const cells = (i: Item) => ({
    title: (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSelect(i.id);
        }}
        className={clsx("text-left font-medium", i.status === "done" && "text-muted line-through decoration-1")}
      >
        {i.title}
      </button>
    ),
    status: i.kind === "task" && (
      <Dropdown variant="bare" label="진행 바꾸기" value={i.status} options={STATUS_OPTIONS} onChange={(status) => onUpdate(i.id, (x) => ({ ...x, status }))}>
        {i.status ? <StatusBadge status={i.status} /> : "—"}
      </Dropdown>
    ),
    priority: i.kind === "task" && (
      <Dropdown variant="bare" label="우선순위 바꾸기" value={i.priority} options={PRIORITY_OPTIONS} onChange={(priority) => onUpdate(i.id, (x) => ({ ...x, priority }))}>
        {i.priority ? <PriorityBadge p={i.priority} /> : "—"}
      </Dropdown>
    ),
    due: i.due && (
      <>
        {fmt(i.due, "M/d (EEE)")} {i.status !== "done" && <Due date={i.due} />}
      </>
    ),
    tags: i.tags.flatMap((id) => tags.filter((t) => t.id === id)).map((t) => <ItemTagChip key={t.id} label={t.label} color={t.color} />),
    progress: i.subItems.length > 0 && (
      <span className="flex items-center gap-2.5 text-[14px] whitespace-nowrap text-muted tabular">
        <ProgressBar value={progress(i) ?? 0} className="md:w-16" />
        {i.subItems.filter((s) => s.done).length}/{i.subItems.length}
      </span>
    ),
  });

  const newRow = (
    <button type="button" onClick={onCreate} className={clsx(rowClass, "border-t border-line text-muted")}>
      <Plus aria-hidden className="size-5" strokeWidth={1.6} /> 새 항목
    </button>
  );

  if (rows.length === 0)
    return (
      <div className={listClass}>
        <p className={clsx(rowClass, "text-muted")}>이번 달 항목이 없어요</p>
        {newRow}
      </div>
    );

  if (phone)
    return (
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-[15px] font-medium text-muted">{rows.length}개</h2>
          <Dropdown variant="bare" label="정렬" options={COLUMNS.map(([key, label]) => [key, `${label}순`] as const)} value={sort.key} onChange={(key) => setSort((s) => ({ ...s, key }))} />
          <IconButton label={sort.dir === 1 ? "내림차순으로" : "오름차순으로"} onClick={turn}>
            <Arrow />
          </IconButton>
        </div>
        <ul className={listClass}>
          {rows.map((i) => {
            const c = cells(i);
            return (
              <li key={i.id} className="flex flex-col gap-1 px-4 pt-3 pb-2">
                {c.title}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-muted">
                  <KindTag kind={displayKind(i)} />
                  <span>{dateText(i)}</span>
                  {c.due && <span>마감 {c.due}</span>}
                  {c.tags}
                </div>
                {i.kind === "task" && (
                  <div className="flex items-center gap-3.5">
                    {c.status}
                    {c.priority}
                    <span className="flex-1">{c.progress}</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    );

  const head = ([key, label]: (typeof COLUMNS)[number]) => (
    <th key={key} aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className="px-2.5 first:pl-4.5">
      <button type="button" onClick={() => (sort.key === key ? turn() : setSort({ key, dir: 1 }))} className="inline-flex min-h-10 items-center gap-1 hover:text-ink">
        {label}
        {sort.key === key && <Arrow aria-hidden className="size-[15px]" strokeWidth={1.6} />}
      </button>
    </th>
  );
  const cell = "h-13 px-2.5 py-1 whitespace-nowrap";
  return (
    <div className="overflow-x-auto rounded-card border border-line bg-surface">
      <table className="w-full border-collapse text-left text-[15px]">
        <thead>
          <tr className="h-11.5 whitespace-nowrap text-muted [&>th]:font-normal">
            {COLUMNS.slice(0, 6).map(head)}
            <th className="px-2.5">태그</th>
            {head(COLUMNS[6])}
          </tr>
        </thead>
        <tbody>
          {rows.map((i) => {
            const c = cells(i);
            return (
              <tr key={i.id} onClick={() => onSelect(i.id)} className={clsx("cursor-pointer border-t border-line", selection === i.id ? "bg-accent-soft" : "hover:bg-sunken/55")}>
                <td className="h-13 min-w-[230px] py-1 pr-2.5 pl-4.5">{c.title}</td>
                <td className={cell}>
                  <KindTag kind={displayKind(i)} />
                </td>
                <td className={cell}>{c.status}</td>
                <td className={cell}>{c.priority}</td>
                <td className={clsx(cell, !i.start && "text-muted")}>{dateText(i)}</td>
                <td className={cell}>{c.due}</td>
                <td className={cell}>
                  <span className="flex gap-2">{c.tags}</span>
                </td>
                <td className={cell}>{c.progress}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {newRow}
    </div>
  );
}
