"use client";

import clsx from "clsx";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import type { Item } from "@/lib/types";
import { displayKind, KIND_META, statusLabel, type Tag } from "@/lib/items";
import { ItemTagChip, kindIcon, PriorityBadge } from "@/components/ui";
import { endDay, isMultiDay, shortDate, startDay, type CalItem, type Edge } from "./model";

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

/** 종류 색(--k)과 옅은 바탕(--ks) */
export const kindVars = (item: Item) => {
  const { color, soft } = KIND_META[displayKind(item)];
  return { "--k": color, "--ks": soft } as React.CSSProperties;
};

/**
 * 달력의 항목 조각: 언제·우선순위 / 제목 / 태그·하위 항목.
 * 가운데를 끌면 날짜 이동, 좌/우 끝을 끌면 기간 조절.
 */
export function ItemChip({
  item,
  tags,
  selected,
  onSelect,
  onResizeStart,
  dragId,
  bar,
  roomy = false,
}: {
  item: CalItem;
  tags: Tag[];
  selected: boolean;
  onSelect: () => void;
  onResizeStart?: (edge: Edge) => void;
  /** 같은 항목이 여러 주에 걸쳐 그려질 수 있어 드래그 id를 따로 받는다 */
  dragId?: string;
  /** 여러 날 막대일 때: 이 줄에서 실제 시작/끝이 보이는지 */
  bar?: { capLeft: boolean; capRight: boolean };
  /** 폰의 하루 목록처럼 자리가 넉넉할 때 */
  roomy?: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: dragId ?? `item:${item.id}` });
  const Icon = kindIcon[displayKind(item)];
  const itemTags = item.tags.flatMap((id) => tags.filter((t) => t.id === id));
  const done = item.status === "done";
  const when = isMultiDay(item) ? `${shortDate(startDay(item))}–${shortDate(endDay(item))}` : item.allDay ? "종일" : item.start.slice(11, 16);
  const { capLeft, capRight } = bar ?? { capLeft: true, capRight: true };

  return (
    <button
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      type="button"
      onClick={onSelect}
      title={item.status && statusLabel[item.status]}
      style={kindVars(item)}
      className={clsx(
        draggableClass,
        "group relative flex w-full flex-col gap-px bg-(--ks) text-left leading-[1.4] hover:ring-[1.5px] hover:ring-(--k) hover:ring-inset",
        roomy ? "rounded-xl px-3 pt-[9px] pb-2.5 text-[16px]" : "px-[9px] pt-[5px] pb-1.5 text-[14px]",
        !roomy && capLeft && "rounded-l-[9px]",
        !roomy && capRight && "rounded-r-[9px]",
        bar && "h-full overflow-hidden",
        selected && "ring-[1.5px] ring-(--k) ring-inset",
        isDragging && "opacity-40",
      )}
    >
      {onResizeStart && capLeft && <ResizeHandle edge="start" visible={selected} onStart={() => onResizeStart("start")} />}
      <span className={clsx("flex items-center gap-[5px] whitespace-nowrap text-(--k) tabular", roomy ? "text-[14px]" : "text-[13px]")}>
        <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={1.9} />
        {when}
        {item.kind === "task" && item.priority && (
          <span className="ml-auto flex">
            <PriorityBadge p={item.priority} compact />
          </span>
        )}
      </span>
      <span className={clsx(bar ? "truncate" : "line-clamp-2", done && "text-muted line-through decoration-1")}>{item.title}</span>
      {(itemTags.length > 0 || item.subItems.length > 0) && (
        <span className={clsx("flex gap-x-2 [&>span]:text-[13px]", bar ? "overflow-hidden whitespace-nowrap" : "flex-wrap")}>
          {itemTags.map((t) => (
            <ItemTagChip key={t.id} label={t.label} color={t.color} />
          ))}
          {item.subItems.length > 0 && (
            <span className="text-muted">
              {item.subItems.filter((s) => s.done).length}/{item.subItems.length} 끝남
            </span>
          )}
        </span>
      )}
      {onResizeStart && capRight && <ResizeHandle edge="end" visible={selected} onStart={() => onResizeStart("end")} />}
    </button>
  );
}

/** 미배치 보관함의 할 일 (날짜 칸으로 끌어서 배치) */
export function TrayChip({ item, selected, onSelect }: { item: Item; selected: boolean; onSelect: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `item:${item.id}` });
  return (
    <button
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      type="button"
      onClick={onSelect}
      className={clsx(
        draggableClass,
        "flex min-h-11 max-w-full items-center gap-2 rounded-xl border bg-surface px-3 py-1 text-left text-[15px] hover:bg-sunken",
        selected ? "border-accent" : "border-line",
        isDragging && "opacity-40",
      )}
    >
      {item.priority && <PriorityBadge p={item.priority} />}
      {item.title}
    </button>
  );
}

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
