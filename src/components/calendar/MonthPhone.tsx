"use client";

import clsx from "clsx";
import { useDroppable } from "@dnd-kit/core";
import { Plus } from "lucide-react";
import { displayKind, KIND_META, type Tag } from "@/lib/items";
import { TODAY } from "@/lib/today";
import { fmt } from "@/lib/date";
import { Button, Group, kindIcon } from "@/components/ui";
import { dropClass, ItemChip } from "./items";
import { WeekdayRow } from "./MonthGrid";
import { itemsOn, weeksOf, type CalItem } from "./model";

/** 폰의 월 보기: 작은 달력에서 날을 고르면 아래에 그날 항목이 나온다. 항목을 길게 눌러 다른 날로 끌 수 있다 */
export function MonthPhone({
  month,
  day,
  onDay,
  items,
  tags,
  selection,
  onSelect,
  onCreateAt,
}: {
  month: Date;
  /** 고른 날 */
  day: string;
  onDay: (day: string) => void;
  items: CalItem[];
  tags: Tag[];
  selection: string | null;
  onSelect: (id: string) => void;
  onCreateAt: (date: string) => void;
}) {
  const onDayItems = itemsOn(items, day);
  return (
    <>
      <div className="overflow-hidden rounded-card border border-line bg-surface">
        <WeekdayRow />
        <div className="grid grid-cols-7">
          {weeksOf(month)
            .flat()
            .map((d) => (
              <DayCell key={d} day={d} inMonth={d.startsWith(fmt(month, "yyyy-MM"))} picked={d === day} items={itemsOn(items, d)} onPick={() => onDay(d)} />
            ))}
        </div>
      </div>
      <Group
        title={<span aria-live="polite">{fmt(day, "M월 d일 EEEE")}</span>}
        right={
          <Button size="sm" variant="ghost" onClick={() => onCreateAt(day)}>
            <Plus /> 이 날에 추가
          </Button>
        }
      >
        {onDayItems.length === 0 && <p className="text-muted">비어 있어요</p>}
        <div className="flex flex-col gap-2">
          {onDayItems.map((i) => (
            <ItemChip key={i.id} item={i} tags={tags} roomy selected={selection === i.id} onSelect={() => onSelect(i.id)} />
          ))}
        </div>
      </Group>
    </>
  );
}

function DayCell({ day, inMonth, picked, items, onPick }: { day: string; inMonth: boolean; picked: boolean; items: CalItem[]; onPick: () => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: `day:${day}` });
  const icons = items.slice(0, items.length > 3 ? 2 : 3);
  return (
    <button
      ref={setNodeRef}
      type="button"
      data-date={day}
      aria-pressed={picked}
      aria-label={`${fmt(day, "M월 d일 EEEE")}, 항목 ${items.length}개`}
      onClick={onPick}
      className={clsx("flex min-h-15 flex-col items-center gap-[3px] border-t border-line py-[5px] text-[15px] -outline-offset-2 tabular", !inMonth && "text-muted", picked && "bg-accent-soft", isOver && dropClass)}
    >
      <span className={clsx("grid size-7.5 place-items-center rounded-full", day === TODAY && "bg-accent font-semibold text-[#141413]")}>{Number(day.slice(8))}</span>
      <span className="flex h-3.5 items-center gap-0.5">
        {icons.map((i) => {
          const kind = displayKind(i);
          const Icon = kindIcon[kind];
          return <Icon key={i.id} aria-hidden className="size-[13px]" strokeWidth={2} style={{ color: KIND_META[kind].color }} />;
        })}
        {items.length > 3 && <span className="text-[12px] leading-none font-medium text-muted">+{items.length - 2}</span>}
      </span>
    </button>
  );
}
