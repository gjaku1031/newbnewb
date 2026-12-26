"use client";

import { useState } from "react";
import clsx from "clsx";
import { DndContext, DragOverlay, MouseSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import type { Item, ItemStatus, Priority } from "@/lib/types";
import { readGuide, toRecord } from "@/lib/guide";
import { byEnd, isPast, PRIORITIES, priorityLabel, STATUSES, statusLabel } from "@/lib/items";
import { toggleStar, updateItem } from "@/lib/itemStore";
import { TODAY } from "@/lib/today";
import { DDay, PointsBadge, StarButton } from "@/components/ui";
import { toast } from "@/components/Toast";
import { dropClass } from "./items";
import { PastTasks } from "./PastTasks";

const priorityClass: Record<Priority, string> = { high: "bg-(--high) text-(--high-ink)", mid: "bg-(--mid) text-(--mid-ink)", low: "bg-(--low) text-(--low-ink)" };

/** 칸반: 가로는 상태 넷, 세로는 중요도 셋. 폰에서는 상태를 골라 한 줄씩 본다 */
export function Board({ items, phone, onOpen, onHot }: { items: Item[]; phone: boolean; onOpen: (id: string) => void; onHot: (id: string | null) => void }) {
  const [tab, setTab] = useState<ItemStatus>("todo");
  const [dragging, setDragging] = useState<string | null>(null);
  // 마우스로만 끈다. 손가락으로는 카드를 눌러 창에서 바꾼다 (끌면 화면이 움직여야 하므로)
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }));

  const tasks = items.filter((i) => i.kind === "task" && !isPast(i, TODAY)).sort(byEnd);
  const inStatus = (s: ItemStatus) => tasks.filter((i) => i.status === s);
  const points = (list: Item[]) => list.reduce((sum, i) => sum + (i.points ?? 0), 0);

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    const before = items.find((i) => i.id === active.id);
    if (!over || !before) return;
    const [status, priority] = String(over.id).split(":") as [ItemStatus, Priority];
    if (before.status === status && before.priority === priority) return;
    updateItem(before.id, (i) => ({ ...i, status, priority }));
    if (before.status !== "done" && toRecord(readGuide(before.guide), status === "done")) return toast("마쳤어요. 이번에 정한 것을 위키에 남길까요?", { label: "기록하기", href: `/tasks?item=${encodeURIComponent(before.id)}` });
    toast(`${statusLabel[status]} · ${priorityLabel[priority]}로 옮겼어요`, {
      label: "되돌리기",
      onClick: () => updateItem(before.id, (i) => ({ ...i, status: before.status, priority: before.priority })),
    });
  };
  const cell = (status: ItemStatus, priority: Priority, className: string) => (
    <Cell key={status} status={status} priority={priority} className={className}>
      {inStatus(status)
        .filter((i) => (i.priority ?? "mid") === priority)
        .map((i) => (
          <Card key={i.id} item={i} drags={!phone} onOpen={() => onOpen(i.id)} onHot={onHot} />
        ))}
    </Cell>
  );
  const lifted = tasks.find((i) => i.id === dragging);

  return (
    <DndContext id="board-dnd" sensors={sensors} collisionDetection={pointerWithin} onDragStart={(e) => setDragging(String(e.active.id))} onDragCancel={() => setDragging(null)} onDragEnd={onDragEnd}>
      {phone ? (
        <section aria-label="칸반" className="flex flex-col gap-3">
          <div role="group" aria-label="상태" className="grid grid-cols-4 gap-1 rounded-btn bg-sunken p-1">
            {STATUSES.map((s) => (
              <button key={s} type="button" aria-pressed={s === tab} onClick={() => setTab(s)} className={clsx("min-h-10 rounded-[10px] text-[15px] whitespace-nowrap tabular", s === tab ? "bg-surface font-semibold ring-1 ring-line" : "text-muted")}>
                {statusLabel[s]} {inStatus(s).length}
              </button>
            ))}
          </div>
          <div className="overflow-hidden rounded-card border border-line bg-surface">
            {PRIORITIES.map((p, i) => (
              <div key={p} className={clsx("grid grid-cols-[36px_minmax(0,1fr)]", i > 0 && "border-t border-line")}>
                <div className={clsx("grid place-items-center font-semibold", priorityClass[p])}>{priorityLabel[p]}</div>
                {cell(tab, p, "min-h-16")}
              </div>
            ))}
            {tab === "done" && <PastTasks items={items} onOpen={onOpen} />}
          </div>
        </section>
      ) : (
        <section aria-label="칸반" className="grid grid-cols-[44px_repeat(4,minmax(0,1fr))] overflow-hidden rounded-card border border-line bg-surface">
          <div className="border-b border-line" />
          {STATUSES.map((s) => (
            <h3 key={s} className="flex flex-wrap items-baseline gap-x-2 border-b border-l border-line px-3.5 py-3 font-semibold">
              {statusLabel[s]} <span className="tabular">{inStatus(s).length}</span>
              <span className="ml-auto text-[14px] font-normal text-muted tabular">{points(inStatus(s))} 포인트</span>
            </h3>
          ))}
          {PRIORITIES.map((p, i) => (
            <div key={p} className="contents">
              <div className={clsx("grid place-items-center text-[17px] font-semibold", priorityClass[p])}>{priorityLabel[p]}</div>
              {STATUSES.map((s) => cell(s, p, clsx("min-h-28 border-l border-line", i > 0 && "border-t")))}
            </div>
          ))}
          <PastTasks items={items} onOpen={onOpen} />
        </section>
      )}
      <DragOverlay dropAnimation={null}>{lifted && <CardFace item={lifted} className="rotate-[1.5deg] border-ink opacity-95" />}</DragOverlay>
    </DndContext>
  );
}

function Cell({ status, priority, className, children }: { status: ItemStatus; priority: Priority; className?: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `${status}:${priority}` });
  return (
    <div
      ref={setNodeRef}
      role="group"
      aria-label={`${statusLabel[status]} ${priorityLabel[priority]}`}
      className={clsx("grid grid-cols-[repeat(auto-fill,minmax(min(168px,100%),1fr))] content-start gap-2 p-2.5", className, isOver && dropClass)}
    >
      {children}
    </div>
  );
}

function Card({ item, drags, onOpen, onHot }: { item: Item; drags: boolean; onOpen: () => void; onHot: (id: string | null) => void }) {
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: item.id, disabled: !drags });
  return (
    <div ref={setNodeRef} {...listeners} onPointerEnter={(e) => e.pointerType === "mouse" && onHot(item.id)} onPointerLeave={() => onHot(null)} className={clsx("grid", isDragging && "opacity-30")}>
      <CardFace item={item} onOpen={onOpen} />
    </div>
  );
}

/** 카드에는 업무 내용, D-day, 별, 스토리 포인트만 */
function CardFace({ item, onOpen, className }: { item: Item; onOpen?: () => void; className?: string }) {
  return (
    <article className={clsx("relative flex cursor-pointer flex-col justify-between gap-2.5 rounded-xl border border-line bg-bg px-3 py-2.5 select-none hover:border-ink", className)}>
      <button
        type="button"
        onClick={onOpen}
        className={clsx("text-left leading-[1.4] outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent-ink", item.status === "done" && "text-muted line-through")}
      >
        {item.title}
      </button>
      <span className="flex items-center gap-2 text-[15px]">
        <DDay item={item} />
        <StarButton on={!!item.starred} onToggle={() => updateItem(item.id, toggleStar)} className="-my-[3px] -mr-1 ml-auto" />
        <PointsBadge points={item.points} />
      </span>
    </article>
  );
}
