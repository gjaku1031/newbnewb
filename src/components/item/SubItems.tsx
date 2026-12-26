"use client";

import { useState } from "react";
import clsx from "clsx";
import { Check, Plus, X } from "lucide-react";
import type { SubItem } from "@/lib/types";
import { newClientId } from "@/components/workspace/store";
import { IconButton, listClass } from "@/components/ui";

/** 하위 항목: 체크, 이름 고치기, 지우기, 추가 */
export function SubItems({ list, onChange }: { list: SubItem[]; onChange: (list: SubItem[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const title = draft.trim();
    if (!title) return;
    onChange([...list, { id: newClientId("s"), title, done: false }]);
    setDraft("");
  };
  const rowClass = "flex items-center gap-0.5 py-0.5 pr-1 pl-1";
  const inputClass = "min-h-11 min-w-0 flex-1 rounded-xl bg-transparent px-2 -outline-offset-2";
  return (
    <ul aria-label="하위 항목" className={listClass}>
      {list.map((s) => (
        <li key={s.id} className={rowClass}>
          <button type="button" role="checkbox" aria-checked={s.done} aria-label={s.title} onClick={() => onChange(list.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)))} className="group grid size-11 shrink-0 place-items-center rounded-xl">
            <span className={clsx("grid size-6 place-items-center rounded-lg border-[1.6px]", s.done ? "border-accent bg-accent text-[#141413]" : "border-muted text-transparent group-hover:text-muted")}>
              <Check className="size-[15px]" strokeWidth={2.6} />
            </span>
          </button>
          <input
            aria-label="하위 항목 이름"
            value={s.title}
            maxLength={500}
            onChange={(e) => onChange(list.map((x) => (x.id === s.id ? { ...x, title: e.target.value } : x)))}
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            className={clsx(inputClass, s.done && "text-muted line-through")}
          />
          <IconButton label={`${s.title} 삭제`} onClick={() => onChange(list.filter((x) => x.id !== s.id))}>
            <X />
          </IconButton>
        </li>
      ))}
      <li className={rowClass}>
        <span aria-hidden className="grid size-11 shrink-0 place-items-center text-muted">
          <Plus className="size-5" strokeWidth={1.6} />
        </span>
        <input
          value={draft}
          maxLength={500}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            // 창 전체가 저장되지 않게
            e.preventDefault();
            if (!e.nativeEvent.isComposing) add();
          }}
          onBlur={add}
          placeholder="하위 항목 추가"
          aria-label="하위 항목 추가"
          enterKeyHint="done"
          className={inputClass}
        />
      </li>
    </ul>
  );
}
