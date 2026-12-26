"use client";

import clsx from "clsx";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Menu } from "lucide-react";
import { logStateLabel, spanOf, titleOf, type LogEntry } from "@/lib/workLog";
import { Pill, smallClass } from "@/components/ui";

/** 중요한 순서. 손잡이를 끌거나, 손잡이에서 스페이스바를 누르고 화살표로 옮긴다 */
export function OrderList({ entries, onOrder }: { entries: LogEntry[]; onOrder: (entries: LogEntry[]) => void }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 3 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const at = (id: string | number) => entries.findIndex((e) => e.id === id);
  const name = (id: string | number) => titleOf(entries[at(id)]);
  const announcements: Announcements = {
    onDragStart: ({ active }) => `‘${name(active.id)}’을 들었어요. 지금 ${at(active.id) + 1}번째예요.`,
    onDragOver: ({ over }) => (over ? `${at(over.id) + 1}번째 자리예요.` : undefined),
    onDragEnd: ({ over }) => (over ? `${at(over.id) + 1}번째에 놓았어요.` : "제자리에 놓았어요."),
    onDragCancel: () => "제자리로 돌렸어요.",
  };
  return (
    <DndContext
      id="worklog-order"
      sensors={sensors}
      collisionDetection={closestCenter}
      accessibility={{ announcements, screenReaderInstructions: { draggable: "스페이스바를 눌러 들고, 위아래 화살표로 옮긴 뒤 스페이스바로 놓아요." } }}
      onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id) onOrder(arrayMove(entries, at(active.id), at(over.id)));
      }}
    >
      <SortableContext items={entries.map((e) => e.id)} strategy={verticalListSortingStrategy}>
        <ol className="rounded-card border border-line [&>li+li]:border-t [&>li+li]:border-line">
          {entries.map((e, i) => (
            <Row key={e.id} entry={e} n={i + 1} />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

export const stateTone = { done: "ok", doing: "accent", plan: undefined } as const;

function Row({ entry, n }: { entry: LogEntry; n: number }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: entry.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={clsx("flex min-h-14 items-center gap-2 bg-surface py-1.5 pr-3.5 pl-1.5 first:rounded-t-card last:rounded-b-card", isDragging && "relative z-[2] rounded-btn! ring-1 ring-line-strong")}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`${titleOf(entry)} 순서 바꾸기`}
        className={clsx("grid size-11 shrink-0 touch-none place-items-center rounded-xl text-muted hover:bg-sunken hover:text-ink", isDragging ? "cursor-grabbing!" : "cursor-grab!")}
      >
        <Menu aria-hidden className="size-5" strokeWidth={1.6} />
      </button>
      <b className="w-5.5 shrink-0 text-center font-semibold tabular">{n}</b>
      <span className="min-w-0 flex-1 leading-snug">{titleOf(entry)}</span>
      <time className={clsx(smallClass, "tabular max-md:hidden")}>{spanOf(entry)}</time>
      <Pill tone={stateTone[entry.state]}>{logStateLabel[entry.state]}</Pill>
    </li>
  );
}
