"use client";

import { useState } from "react";
import clsx from "clsx";
import { closestCenter, DndContext, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, defaultAnimateLayoutChanges, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Pin, X } from "lucide-react";
import type { Note } from "@/lib/kakaoTypes";
import { fmt } from "@/lib/date";
import { addNote, deleteNote, orderNotes, useNotes } from "@/lib/kakaoStore";
import { BotIcon } from "@/components/BotIcon";
import { toast } from "@/components/Toast";
import { Button, fieldClass, IconButton, listClass } from "@/components/ui";

/** 업무 화면 맨 위의 노트. 늘 전부 보이고, 손잡이를 끌거나 손잡이에서 위아래 화살표로 순서를 바꾼다 */
export function Notes() {
  const notes = useNotes();
  const [adding, setAdding] = useState(false);
  const sensors = useSensors(useSensor(MouseSensor), useSensor(TouchSensor));
  const ids = notes.map((n) => n.id);
  const move = (from: number, to: number) => {
    if (from !== to && from >= 0 && to >= 0 && to < ids.length) orderNotes(arrayMove(ids, from, to));
  };
  const drop = ({ active, over }: DragEndEvent) => over && move(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));

  return (
    <DndContext id="notes-dnd" sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop}>
      <ul aria-label="노트" className={listClass}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {notes.map((n, i) => (
            <Row key={n.id} note={n} movable={notes.length > 1} onMove={(by) => move(i, i + by)} />
          ))}
        </SortableContext>
        <li className="flex min-h-12 items-center px-2 py-1">{adding ? <NewNote onClose={() => setAdding(false)} /> : <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>노트 추가</Button>}</li>
      </ul>
    </DndContext>
  );
}

function Row({ note: n, movable, onMove }: { note: Note; movable: boolean; onMove: (by: number) => void }) {
  const [open, setOpen] = useState(false);
  // 화살표로 옮길 때도 미끄러지게 한다
  const { listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: n.id, animateLayoutChanges: (a) => defaultAnimateLayoutChanges({ ...a, wasDragging: true }) });
  return (
    <li
      ref={setNodeRef}
      data-note={n.id}
      style={{ transform: CSS.Translate.toString(transform && { ...transform, x: 0 }), transition: [transition, "box-shadow 0.18s, background-color 0.18s"].filter(Boolean).join(", ") }}
      className={clsx("flex min-h-13 items-center gap-2 bg-surface py-1 pr-1 pl-2", isDragging && "relative z-10 rounded-btn shadow-[0_8px_24px_rgb(0_0_0/0.16)] ring-1 ring-line-strong")}
    >
      {movable && (
        <button
          ref={setActivatorNodeRef}
          {...listeners}
          type="button"
          aria-label={`${n.text} 순서 바꾸기`}
          title="끌어서 순서 바꾸기"
          onKeyDown={(e) => {
            const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
            if (!by) return;
            e.preventDefault();
            onMove(by);
          }}
          className={clsx("grid h-11 w-8 shrink-0 touch-none place-items-center rounded-lg text-muted hover:bg-sunken", isDragging ? "cursor-grabbing" : "cursor-grab")}
        >
          <GripVertical aria-hidden className="size-5" strokeWidth={1.6} />
        </button>
      )}
      {n.claude ? (
        <BotIcon />
      ) : (
        <span className="grid w-9 shrink-0 place-items-center text-muted">
          <Pin aria-hidden className="size-5" strokeWidth={1.6} />
        </span>
      )}
      <NoteText note={n} open={open} onToggle={() => setOpen(!open)} />
      <IconButton
        label={`${n.text} 지우기`}
        title="지우기"
        onClick={() => {
          const undo = deleteNote(n.id);
          toast("노트를 지웠어요", { label: "되돌리기", onClick: undo });
        }}
      >
        <X />
      </IconButton>
    </li>
  );
}

/** Claude가 올린 것은 누르면 카톡 원문이 펼쳐진다 */
function NoteText({ note: n, open, onToggle }: { note: Note; open: boolean; onToggle: () => void }) {
  const who = <span className="shrink-0 text-[14px] text-muted">{[n.by, fmt(n.at, "M/d")].filter(Boolean).join(" · ")}</span>;
  if (!n.quote)
    return (
      <>
        <span className="min-w-0 flex-1 py-1.5 leading-snug">{n.text}</span>
        {who}
      </>
    );
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg px-1 py-1.5 text-left leading-snug hover:bg-sunken">
      <span className="min-w-0 flex-1">
        {n.text}
        {open && <q className="mt-1 block text-[15px] whitespace-pre-wrap text-muted">{n.quote}</q>}
      </span>
      {who}
    </button>
  );
}

function NewNote({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState("");
  return (
    <form
      className="flex flex-1 items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        addNote({ text: text.trim() });
        toast("노트를 추가했어요");
        onClose();
      }}
    >
      <input
        autoFocus
        aria-label="새 노트"
        placeholder="잊지 말아야 할 것"
        maxLength={200}
        autoComplete="off"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && !e.nativeEvent.isComposing && onClose()}
        className={clsx(fieldClass, "min-w-0 flex-1")}
      />
      <Button size="sm" type="submit" variant="primary">
        추가
      </Button>
      <Button size="sm" variant="ghost" onClick={onClose} className="max-md:hidden">
        취소
      </Button>
    </form>
  );
}
