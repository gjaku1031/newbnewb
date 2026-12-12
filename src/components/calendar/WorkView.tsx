"use client";

import { useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  type CollisionDetection,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { addMonths, parseISO, startOfMonth } from "date-fns";
import { CalendarDays, ChevronLeft, ChevronRight, Inbox, Plus, Table2 } from "lucide-react";
import type { Item } from "@/lib/types";
import { displayKind } from "@/lib/items";
import { fmt } from "@/lib/date";
import { updateItem, useItems, useTags } from "@/lib/itemStore";
import { openItem, useOpenItem } from "@/components/item/ItemPeek";
import { NewItemDialog } from "@/components/item/NewItemDialog";
import { toast } from "@/components/Toast";
import { TODAY } from "@/lib/today";
import { Button, IconButton, PriorityBadge, Seg } from "@/components/ui";
import { usePhone } from "@/components/usePhone";
import { Filters, NOTHING_HIDDEN, type Hidden } from "./Filters";
import { DropZone, kindVars, TrayChip } from "./items";
import { MonthGrid } from "./MonthGrid";
import { MonthPhone } from "./MonthPhone";
import { TableView } from "./TableView";
import { applyResize, asCal, dateAtPoint, dateKey, daysBetween, dragItemId, isPlaced, parseDropDate, shiftItem, startDay, type Edge } from "./model";

/** 드롭 위치는 막대 전체가 아니라 포인터(손가락) 아래 칸으로 판단 */
const collision: CollisionDetection = (args) => {
  const hit = pointerWithin(args);
  return hit.length ? hit : rectIntersection(args);
};

type View = "calendar" | "table";
const VIEWS = [
  ["calendar", <><CalendarDays aria-hidden /> 캘린더</>],
  ["table", <><Table2 aria-hidden /> 데이터베이스</>],
] as const;

/** "작업" 화면: 같은 데이터·필터로 캘린더 / 데이터베이스(표) 보기 전환 (둘 다 월별) */
export function WorkView() {
  const phone = usePhone();
  const items = useItems();
  const tags = useTags();
  const selection = useOpenItem();
  const [view, setView] = useState<View>("calendar");
  const [hidden, setHidden] = useState<Hidden>(NOTHING_HIDDEN);
  const [month, setMonth] = useState<Date>(() => startOfMonth(parseISO(TODAY)));
  /** 폰 달력에서 고른 날 */
  const [day, setDay] = useState(TODAY);
  /** 새 항목 창: null = 닫힘, "" = 날짜 없이, "YYYY-MM-DD" = 그 날짜로 */
  const [creating, setCreating] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  /** 여러 날 항목을 가운데쯤 잡고 끌 때, 잡은 지점이 시작일에서 며칠 떨어졌는지 */
  const grabOffset = useRef(0);

  // 마우스는 5px 움직이면 드래그, 터치(아이패드·아이폰)는 길게 눌러 드래그
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
  );

  const itemOf = (id?: string | null) => (id ? items.find((i) => i.id === id) : undefined);

  /** 거르기: 유형이 숨겨졌거나, 붙은 태그 중 하나라도 숨겨졌으면 안 보임 */
  const isVisible = (i: Item) =>
    !hidden.kinds.has(displayKind(i)) && !i.tags.some((t) => hidden.tags.has(t)) && !(i.kind === "task" && i.status && hidden.status.has(i.status));

  // 표 보기: 이번 달에 걸친 항목 + 날짜는 없지만 마감이 이번 달인 할 일
  const monthKey = fmt(month, "yyyy-MM");
  const inMonth = (i: Item) => {
    if (i.start) {
      const s = i.start.slice(0, 7);
      const e = (i.end ?? i.start).slice(0, 7);
      return s <= monthKey && e >= monthKey;
    }
    return !!i.due && i.due.slice(0, 7) === monthKey;
  };
  const tableRows = items.filter(isVisible).filter(inMonth);

  const placed = items.filter(isPlaced).filter(isVisible).map(asCal);
  const unscheduled = items.filter((i) => i.kind === "task" && !i.start && isVisible(i) && i.status !== "done");

  const onDragStart = (e: DragStartEvent) => {
    const id = String(e.active.id);
    setDragging(id);
    grabOffset.current = 0;
    const it = itemOf(dragItemId(id));
    const act = e.activatorEvent as MouseEvent | TouchEvent;
    const pt = "touches" in act ? act.touches[0] : act;
    // 폰은 고른 날의 목록에서 끌기 시작한다
    const grabbed = it?.start && pt ? (dateAtPoint(pt.clientX, pt.clientY) ?? (phone ? day : null)) : null;
    if (it?.start && grabbed) grabOffset.current = Math.max(0, daysBetween(it.start.slice(0, 10), grabbed));
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    if (!over) return;
    const id = dragItemId(String(active.id));
    const it = itemOf(id);
    if (!it) return;
    const overId = String(over.id);

    // 보관함으로: 할 일만 미배치로
    if (overId === "tray") {
      if (it.kind === "task" && it.start) {
        updateItem(id, (i) => ({ ...i, start: undefined, end: undefined, allDay: undefined }));
        toast(`‘${it.title}’ 미배치로 옮김`);
      }
      return;
    }

    const date = parseDropDate(overId);
    if (!date) return;
    setDay(date);

    if (!it.start) {
      // 미배치 할 일 → 그 날 종일 배치
      updateItem(id, (i) => ({ ...i, start: `${date}T00:00`, end: `${date}T23:59`, allDay: true }));
      toast(`‘${it.title}’ ${fmt(date, "M월 d일 (EEE)")}에 배치`);
      return;
    }

    const cal = asCal(it);
    const delta = daysBetween(startDay(cal), date) - grabOffset.current;
    if (delta === 0) return;
    const moved = shiftItem(cal, delta);
    updateItem(id, (i) => ({ ...i, start: moved.start, end: moved.end }));
    toast(`‘${it.title}’ ${fmt(startDay(moved), "M월 d일 (EEE)")}로 이동`);
  };

  const resizeItem = (id: string, edge: Edge, date: string) => {
    const it = itemOf(id);
    if (!it?.start) return;
    const cal = asCal(it);
    const next = applyResize(cal, edge, date);
    if (next.start === cal.start && next.end === cal.end) return;
    updateItem(id, (i) => ({ ...i, start: next.start, end: next.end }));
    const s = fmt(next.start, "M월 d일");
    const e = fmt(next.end, "M월 d일");
    toast(s === e ? `‘${it.title}’ ${s} 하루` : `‘${it.title}’ ${s} – ${e}`);
  };

  const showMonth = (next: Date) => {
    setMonth(next);
    const key = dateKey(next);
    setDay(TODAY.startsWith(key.slice(0, 7)) ? TODAY : key);
  };
  const dragged = itemOf(dragging && dragItemId(dragging));
  const newButton = (className: string) => (
    <Button variant="primary" size="sm" onClick={() => setCreating("")} className={className}>
      <Plus /> 새 항목
    </Button>
  );

  return (
    <DndContext
      id="calendar-dnd"
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <IconButton label="이전 달" onClick={() => showMonth(addMonths(month, -1))}>
              <ChevronLeft />
            </IconButton>
            <h2 aria-live="polite" className="min-w-[132px] text-center font-serif text-[22px] leading-snug font-medium max-md:flex-1">
              {fmt(month, "yyyy년 M월")}
            </h2>
            <IconButton label="다음 달" onClick={() => showMonth(addMonths(month, 1))}>
              <ChevronRight />
            </IconButton>
            <Button size="sm" onClick={() => showMonth(startOfMonth(parseISO(TODAY)))}>
              오늘
            </Button>
            <Seg label="보기" value={view} onChange={setView} options={VIEWS} className="max-md:w-full md:ml-auto" />
            {newButton("max-md:hidden")}
          </div>
          {/* 폰에서는 한 줄로 두고 옆으로 민다 */}
          <div className="flex gap-2 max-md:-mx-5 max-md:overflow-x-auto max-md:px-5 max-md:py-0.5 max-md:[scrollbar-width:none] md:flex-wrap">
            {newButton("shrink-0 md:hidden")}
            <Filters tags={tags} hidden={hidden} onChange={setHidden} />
          </div>
        </div>

        {view === "calendar" ? (
          <>
            {/* 미배치 할 일 보관함 */}
            <DropZone id="tray" className="flex flex-wrap items-center gap-2 rounded-card border border-dashed border-line-strong px-3.5 py-2.5">
              <span className="mr-1 flex items-center gap-[7px] text-[15px] text-muted">
                <Inbox aria-hidden className="size-5" strokeWidth={1.6} />
                미배치 {unscheduled.length}
              </span>
              {unscheduled.map((i) => (
                <TrayChip key={i.id} item={i} selected={selection === i.id} onSelect={() => openItem(i.id)} />
              ))}
            </DropZone>
            {phone ? (
              <MonthPhone month={month} day={day} onDay={setDay} items={placed} tags={tags} selection={selection} onSelect={openItem} onCreateAt={setCreating} />
            ) : (
              <MonthGrid month={month} items={placed} tags={tags} selection={selection} onSelect={openItem} onResize={resizeItem} onCreateAt={setCreating} />
            )}
          </>
        ) : (
          <TableView items={tableRows} tags={tags} selection={selection} onSelect={openItem} onUpdate={updateItem} onCreate={() => setCreating("")} />
        )}
      </div>

      <DragOverlay dropAnimation={null}>
        {dragged && (
          <div style={kindVars(dragged)} className="flex w-fit max-w-[240px] items-center gap-2 rounded-[9px] border-[1.5px] border-(--k) bg-(--ks) px-2.5 py-1.5 text-[14px]">
            {dragged.priority && <PriorityBadge p={dragged.priority} compact />}
            <span className="truncate">{dragged.title}</span>
          </div>
        )}
      </DragOverlay>

      {creating !== null && (
        <NewItemDialog
          date={creating || undefined}
          onClose={() => setCreating(null)}
          onCreated={(id) => {
            setCreating(null);
            openItem(id);
          }}
        />
      )}
    </DndContext>
  );
}
