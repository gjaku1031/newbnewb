"use client";

import { useRef, useState } from "react";
import clsx from "clsx";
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
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Item } from "@/lib/types";
import { fmt } from "@/lib/date";
import { addItem, updateItem, useItems } from "@/lib/itemStore";
import { EventWindow } from "@/components/item/EventWindow";
import { openItem, useOpenItem } from "@/components/item/ItemPeek";
import { TaskWindow, type NewItem } from "@/components/item/TaskWindow";
import { toast } from "@/components/Toast";
import { TODAY } from "@/lib/today";
import { Button, Group, IconButton, PageBody, PageHeader } from "@/components/ui";
import { usePhone } from "@/components/usePhone";
import { Board } from "./Board";
import { Notes } from "@/components/note/Notes";
import { ReportWindow } from "@/components/report/ReportWindow";
import { WorkLogWindow } from "@/components/worklog/WorkLogWindow";
import { Lifted } from "./items";
import { MonthGrid } from "./MonthGrid";
import { MonthPhone } from "./MonthPhone";
import { applyResize, asCal, dateAtPoint, dateKey, daysBetween, dragItemId, parseDropDate, shiftItem, type Edge } from "./model";

/** 드롭 위치는 막대 전체가 아니라 포인터(손가락) 아래 칸으로 판단 */
const collision: CollisionDetection = (args) => {
  const hit = pointerWithin(args);
  return hit.length ? hit : rectIntersection(args);
};

/** "업무" 화면: 위에 칸반, 아래에 캘린더 */
export function WorkView() {
  const phone = usePhone();
  const items = useItems();
  const selection = useOpenItem();
  const [month, setMonth] = useState<Date>(() => startOfMonth(parseISO(TODAY)));
  /** 폰 달력에서 고른 날 */
  const [day, setDay] = useState(TODAY);
  const [eventsOnly, setEventsOnly] = useState(false);
  const [starsOnly, setStarsOnly] = useState(false);
  const [hideDone, setHideDone] = useState(false);
  const [creating, setCreating] = useState<{ kind: Item["kind"]; day?: string; starred?: boolean } | null>(null);
  const [reporting, setReporting] = useState(false);
  const [logging, setLogging] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  /** 마우스를 올린 항목. 칸반과 캘린더에서 함께 짚는다 */
  const [hot, setHot] = useState<string | null>(null);
  /** 여러 날 항목을 가운데쯤 잡고 끌 때, 잡은 지점이 시작날에서 며칠 떨어졌는지 */
  const grabOffset = useRef(0);

  // 마우스는 5px 움직이면 드래그, 터치(아이패드·아이폰)는 길게 눌러 드래그
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
  );

  const itemOf = (id?: string | null) => (id ? items.find((i) => i.id === id) : undefined);
  const placed = items.filter((i) => (!eventsOnly || i.kind === "event") && (!starsOnly || i.starred) && (!hideDone || i.status !== "done")).flatMap(asCal);

  const onDragStart = (e: DragStartEvent) => {
    const id = String(e.active.id);
    setDragging(id);
    grabOffset.current = 0;
    const act = e.activatorEvent as MouseEvent | TouchEvent;
    const pt = "touches" in act ? act.touches[0] : act;
    // 폰은 고른 날의 목록에서 끌기 시작한다
    const grabbed = pt ? (dateAtPoint(pt.clientX, pt.clientY) ?? (phone ? day : null)) : null;
    const [cal] = itemOf(dragItemId(id)) ? asCal(itemOf(dragItemId(id))!) : [];
    if (cal && grabbed) grabOffset.current = Math.max(0, daysBetween(cal.start.slice(0, 10), grabbed));
  };

  const change = (before: Item, next: Pick<Item, "start" | "end">, message: string) => {
    updateItem(before.id, (i) => ({ ...i, ...next }));
    toast(message, { label: "되돌리기", onClick: () => updateItem(before.id, (i) => ({ ...i, start: before.start, end: before.end })) });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    const it = itemOf(dragItemId(String(active.id)));
    const date = over && parseDropDate(String(over.id));
    const [cal] = it ? asCal(it) : [];
    if (!it || !cal || !date) return;
    const delta = daysBetween(cal.start.slice(0, 10), date) - grabOffset.current;
    if (delta === 0) return;
    setDay(date);
    const { start, end } = shiftItem(it, delta);
    change(it, { start, end }, `‘${it.title}’ ${fmt((start ?? end)!, "M월 d일 (EEE)")}로 옮겼어요`);
  };

  const resizeItem = (id: string, edge: Edge, date: string) => {
    const it = itemOf(id);
    const [cal] = it ? asCal(it) : [];
    if (!it || !cal) return;
    const next = applyResize(cal, edge, date);
    if (next.start === cal.start && next.end === cal.end) return;
    // 모르는 쪽 날짜는 모르는 채로 둔다
    const [start, end] = [it.start && next.start, it.end && next.end];
    change(it, { start, end }, `‘${it.title}’ ${start ? fmt(start, "M월 d일") : "모름"} – ${end ? fmt(end, "M월 d일") : "모름"}`);
  };

  const showMonth = (next: Date) => {
    setMonth(next);
    const key = dateKey(next);
    setDay(TODAY.startsWith(key.slice(0, 7)) ? TODAY : key);
  };
  /** 캘린더에서 새로 만들기: '일정만 보기'면 일정, '별만 보기'면 별이 달린 채로 */
  const createAt = (at: string) => setCreating({ kind: eventsOnly ? "event" : "task", day: at, starred: starsOnly || undefined });
  const create = (item: NewItem) => {
    addItem(item);
    setCreating(null);
    if (item.kind === "event" && item.start) {
      setMonth(startOfMonth(parseISO(item.start)));
      setDay(item.start.slice(0, 10));
    }
    toast(item.kind === "event" ? "일정을 만들었어요" : "만들었어요");
  };
  const newLabel = eventsOnly ? "일정" : "업무";
  const dragged = itemOf(dragging && dragItemId(dragging));
  const toggleClass = (on: boolean, color: string) => clsx("shrink-0", on && color);

  return (
    <>
      <PageHeader
        title="업무"
        actions={
          <>
            <Button size="sm" onClick={() => setLogging(true)}>
              업무일지 작성
            </Button>
            <Button size="sm" onClick={() => setReporting(true)}>
              보고
            </Button>
            <Button variant="primary" size="sm" onClick={() => setCreating({ kind: "task" })}>
              새 업무
            </Button>
          </>
        }
      />
      <PageBody className="flex flex-col gap-9">
        <Group title="노트">
          <Notes />
        </Group>
        <Group title="칸반 보드">
          <Board items={items} phone={phone} onOpen={openItem} onHot={setHot} />
        </Group>

        <DndContext id="calendar-dnd" sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragCancel={() => setDragging(null)} onDragEnd={onDragEnd}>
          <Group title="캘린더">
          <section aria-label="캘린더" className="flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 aria-live="polite" className="min-w-[142px] font-serif text-[22px] leading-snug font-medium max-md:flex-1">
                {fmt(month, "yyyy년 M월")}
              </h3>
              <IconButton label="이전 달" onClick={() => showMonth(addMonths(month, -1))}>
                <ChevronLeft />
              </IconButton>
              <Button size="sm" onClick={() => showMonth(startOfMonth(parseISO(TODAY)))}>
                오늘
              </Button>
              <IconButton label="다음 달" onClick={() => showMonth(addMonths(month, 1))}>
                <ChevronRight />
              </IconButton>
              <div className="flex gap-2 max-md:grid max-md:w-full max-md:grid-cols-2 md:ml-auto">
                <Button size="sm" aria-pressed={hideDone} onClick={() => setHideDone(!hideDone)} className={toggleClass(hideDone, "border-accent-ink! bg-accent-soft! font-semibold text-accent-ink!")}>
                  완료 숨기기
                </Button>
                <Button size="sm" aria-pressed={starsOnly} onClick={() => setStarsOnly(!starsOnly)} className={toggleClass(starsOnly, "border-accent-ink! bg-accent-soft! font-semibold text-accent-ink!")}>
                  별만 보기
                </Button>
                <Button size="sm" aria-pressed={eventsOnly} onClick={() => setEventsOnly(!eventsOnly)} className={toggleClass(eventsOnly, "border-(--kind-event)! bg-(--kind-event-soft)! font-semibold text-(--kind-event)!")}>
                  일정만 보기
                </Button>
                <Button size="sm" variant="primary" onClick={() => setCreating({ kind: "event", day: phone ? day : undefined, starred: starsOnly || undefined })}>
                  일정 추가
                </Button>
              </div>
            </div>
            {phone ? (
              <MonthPhone month={month} day={day} onDay={setDay} items={placed} newLabel={newLabel} onSelect={openItem} onCreateAt={createAt} />
            ) : (
              <MonthGrid month={month} items={placed} selection={selection} hot={hot} newLabel={newLabel} onSelect={openItem} onHot={setHot} onResize={resizeItem} onCreateAt={createAt} />
            )}
          </section>
          </Group>
          <DragOverlay dropAnimation={null}>{dragged && <Lifted item={dragged} />}</DragOverlay>
        </DndContext>
      </PageBody>

      {logging && <WorkLogWindow onClose={() => setLogging(false)} />}
      {reporting && <ReportWindow onClose={() => setReporting(false)} />}
      {creating?.kind === "task" && <TaskWindow seed={{ day: creating.day, item: { starred: creating.starred } }} onSave={create} onClose={() => setCreating(null)} />}
      {creating?.kind === "event" && <EventWindow day={creating.day} starred={creating.starred} onSave={create} onClose={() => setCreating(null)} />}
    </>
  );
}
