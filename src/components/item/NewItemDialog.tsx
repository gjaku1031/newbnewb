"use client";

import { useState } from "react";
import type { ItemKind } from "@/lib/types";
import { addItem } from "@/lib/itemStore";
import { TODAY } from "@/lib/today";
import { Sheet } from "@/components/Sheet";
import { Button, fieldClass, Seg } from "@/components/ui";

/** 새 항목: 제목 → 일정/할 일 → (날짜) → 만들기. 할 일은 날짜 없이 만들면 미배치 */
export function NewItemDialog({
  date,
  onCreated,
  onClose,
}: {
  /** 캘린더 칸에서 열었으면 그 날짜 */
  date?: string;
  onCreated: (id: string) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<ItemKind>("task");
  const [day, setDay] = useState(date ?? "");

  const create = () => {
    const t = title.trim();
    if (!t) return;
    const base = { title: t, tags: [], subItems: [], wikiRefs: [] };
    const id =
      kind === "event"
        ? addItem({ ...base, kind, start: `${day || TODAY}T09:00`, end: `${day || TODAY}T10:00` })
        : addItem({
            ...base,
            kind,
            status: "todo",
            priority: "P3",
            ...(day ? { start: `${day}T00:00`, end: `${day}T23:59`, allDay: true } : {}),
          });
    onCreated(id);
  };

  return (
    <Sheet title="새 항목" onClose={onClose}>
      <div className="flex flex-col gap-2.5">
        <input
          data-autofocus
          aria-label="제목"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && create()}
          placeholder="제목"
          enterKeyHint="done"
          className={fieldClass}
        />
        <div className="flex flex-wrap items-center gap-2.5">
          <Seg
            label="유형"
            value={kind}
            options={[
              ["task", "할 일"],
              ["event", "일정"],
            ]}
            onChange={setKind}
          />
          <input type="date" aria-label="날짜" value={day} onChange={(e) => setDay(e.target.value)} className="min-h-11 rounded-xl border border-line-strong bg-surface px-2.5 text-[16px]" />
        </div>
        <div className="flex justify-end gap-2.5">
          <Button variant="ghost" onClick={onClose}>
            취소
          </Button>
          <Button variant="primary" onClick={create} disabled={!title.trim()}>
            만들기
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
