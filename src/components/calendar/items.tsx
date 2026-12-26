"use client";

import clsx from "clsx";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { Star } from "lucide-react";
import type { Item } from "@/lib/types";
import { DDay } from "@/components/ui";
import type { CalItem, Edge } from "./model";

/** 끌 수 있는 조각: 길게 눌러도 글자가 골라지거나 미리보기가 뜨지 않게 */
const draggableClass = "touch-manipulation select-none [-webkit-touch-callout:none]";

/** 좌/우 끝 손잡이 — 끌어서 시작일/종료일을 바꾼다 */
function ResizeHandle({ edge, visible, onStart }: { edge: Edge; visible: boolean; onStart: () => void }) {
  return (
    <span
      role="presentation"
      title={edge === "start" ? "시작일" : "종료일"}
      // 조각 전체를 끄는 것으로 넘어가지 않게 세 가지를 모두 막는다 (마우스는 mousedown, 손가락은 touchstart로 끌기가 시작된다)
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onStart();
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={clsx(
        "absolute inset-y-0 z-[2] flex w-2.5 cursor-ew-resize touch-none items-center justify-center",
        edge === "start" ? "-left-px" : "-right-px",
        visible ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
      )}
    >
      <span className="h-4 w-[3px] rounded-full bg-(--k)" />
    </span>
  );
}

/** 막대 색: 업무는 중요도, 일정은 일정 색. --k는 글자와 테두리, --ks는 바탕 */
const colors = (item: Item) => {
  const [ink, soft] = item.kind === "event" ? ["--kind-event", "--kind-event-soft"] : [`--${item.priority ?? "mid"}-ink`, `--${item.priority ?? "mid"}`];
  return { "--k": `var(${ink})`, "--ks": `var(${soft})` } as React.CSSProperties;
};
export const timeOf = (item: Item) => (item.kind === "event" && !item.allDay ? item.start?.slice(11, 16) : undefined);

const StarMark = () => <Star role="img" aria-label="즐겨찾기" className="mr-1 inline size-3.5 align-[-2px]" fill="currentColor" strokeWidth={0} />;

/** 달력의 막대 한 줄. 가운데를 끌면 날짜 이동, 양 끝을 끌면 기간 조절 */
export function Bar({
  item,
  dragId,
  capLeft,
  capRight,
  hot,
  selected,
  onSelect,
  onHot,
  onResizeStart,
}: {
  item: CalItem;
  /** 같은 항목이 여러 주에 걸쳐 그려질 수 있어 드래그 id를 따로 받는다 */
  dragId: string;
  /** 이 줄에서 실제 시작/끝이 보이는지 */
  capLeft: boolean;
  capRight: boolean;
  /** 칸반에서 같은 업무에 마우스를 올렸다 */
  hot: boolean;
  selected: boolean;
  onSelect: () => void;
  onHot: (id: string | null) => void;
  onResizeStart: (edge: Edge) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: dragId });
  const time = timeOf(item);
  return (
    <button
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      type="button"
      onClick={onSelect}
      onPointerEnter={(e) => e.pointerType === "mouse" && onHot(item.id)}
      onPointerLeave={() => onHot(null)}
      title={item.title}
      style={colors(item)}
      className={clsx(
        draggableClass,
        "group relative block w-full truncate border-[1.5px] bg-(--ks) px-[9px] py-1 text-left text-[14px] leading-[1.4] text-(--k) hover:border-(--k)",
        hot || selected ? "border-(--k)" : "border-transparent",
        capLeft && "rounded-l-[9px]",
        capRight && "rounded-r-[9px]",
        capLeft && item.openStart && "border-l-2 border-l-(--k) [border-left-style:dashed]",
        capRight && item.openEnd && "border-r-2 border-r-(--k) [border-right-style:dashed]",
        item.status === "done" && "line-through opacity-55",
        isDragging && "opacity-40",
      )}
    >
      {capLeft && !item.openStart && <ResizeHandle edge="start" visible={selected} onStart={() => onResizeStart("start")} />}
      {item.starred && <StarMark />}
      {time && <b className="mr-1 font-semibold tabular">{time}</b>}
      {item.title}
      {capRight && !item.openEnd && <ResizeHandle edge="end" visible={selected} onStart={() => onResizeStart("end")} />}
    </button>
  );
}

/** 폰에서 고른 날의 항목 한 줄. 길게 눌러 다른 날로 끌 수 있다 */
export function DayRow({ item, onSelect }: { item: CalItem; onSelect: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `item:${item.id}` });
  return (
    <button
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      type="button"
      onClick={onSelect}
      style={colors(item)}
      className={clsx(draggableClass, "flex min-h-13 w-full items-center gap-3 rounded-xl bg-(--ks) px-3.5 py-2 text-left text-(--k)", isDragging && "opacity-40")}
    >
      {item.kind === "event" && <b className="shrink-0 font-semibold tabular">{timeOf(item) ?? "종일"}</b>}
      <span className={clsx("min-w-0 flex-1", item.status === "done" && "line-through opacity-60")}>
        {item.starred && <StarMark />}
        {item.title}
      </span>
      {item.kind === "task" && (
        <span className="shrink-0 text-[15px]">
          <DDay item={item} />
        </span>
      )}
    </button>
  );
}

/** 끄는 동안 손끝에 붙는 조각 */
export const Lifted = ({ item }: { item: Item }) => (
  <div style={colors(item)} className="w-fit max-w-[240px] truncate rounded-[9px] border-[1.5px] border-(--k) bg-(--ks) px-2.5 py-1 text-[14px] text-(--k)">
    {item.title}
  </div>
);

/** 놓을 수 있는 곳. 날짜 칸이면 date(YYYY-MM-DD)를 준다 (끝 잡고 늘릴 때 좌표→날짜 찾기용) */
export function DropZone({ id, className, date, children, ...rest }: { id: string; date?: string } & React.HTMLAttributes<HTMLDivElement>) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div ref={setNodeRef} data-date={date} {...rest} className={clsx(className, isOver && dropClass)}>
      {children}
    </div>
  );
}
export const dropClass = "!bg-accent-soft outline-2 -outline-offset-2 outline-accent";
