"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import clsx from "clsx";
import { Check, Plus, Trash2, X } from "lucide-react";
import type { Item, SubItem } from "@/lib/types";
import type { Tag } from "@/lib/items";
import { convertKind, withSubItems } from "@/lib/itemStore";
import { dueLabel, dueTone } from "@/lib/date";
import { TODAY } from "@/lib/today";
import { Dropdown, MultiDropdown } from "@/components/Dropdown";
import { Button, IconButton, ItemTagChip, listClass, PriorityBadge, Seg, StatusBadge } from "@/components/ui";
import { useWikiPages } from "@/components/workspace/hooks";
import { PRIORITY_OPTIONS, STATUS_OPTIONS, tagOptions, wikiOptions } from "./options";

/* ───────────── 바로 고치는 글 ───────────── */

/**
 * 평소엔 글자처럼 보이고 그대로 고칠 수 있는 칸. 다른 곳을 누르면 저장, Esc는 고치기 전으로.
 * lines를 주면 여러 줄을 쓰는 칸이라 Enter는 줄바꿈이고 Ctrl/⌘ + Enter로 저장한다. 없으면 Enter로 저장한다 (길면 줄은 넘어간다)
 */
export function EditableText({
  value = "",
  onSave,
  placeholder,
  lines,
  boxed = false,
  className,
  label,
}: {
  value: string | undefined;
  onSave: (v: string) => void;
  placeholder: string;
  lines?: number;
  /** 테두리를 늘 보인다 */
  boxed?: boolean;
  className?: string;
  label: string;
}) {
  /** 고치는 중인 글. null이면 저장된 값을 보인다 */
  const [draft, setDraft] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const cancelled = useRef(false);
  const shown = draft ?? value;

  // 글에 맞게 높이를 늘린다. 창이 열리거나 너비가 바뀌어 줄 수가 달라져도 다시 잰다
  const fit = () => {
    const el = box.current!;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  };
  useLayoutEffect(fit, [shown]);
  useLayoutEffect(() => {
    let width = 0;
    const watch = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === width) return;
      width = entry.contentRect.width;
      fit();
    });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);

  const commit = () => {
    if (!cancelled.current && draft !== null && draft.trim() !== value.trim()) onSave(draft.trim());
    cancelled.current = false;
    setDraft(null);
  };

  return (
    <textarea
      ref={box}
      rows={lines ?? 1}
      aria-label={label}
      value={shown}
      placeholder={placeholder}
      enterKeyHint={lines ? undefined : "done"}
      onChange={(e) => setDraft(lines ? e.target.value : e.target.value.replace(/\n/g, " "))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter" && (!lines || e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === "Escape") {
          // 고치기만 그만두고 패널은 그대로 둔다
          e.preventDefault();
          e.stopPropagation();
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      className={clsx(
        "block resize-none overflow-hidden rounded-xl border leading-relaxed",
        boxed ? "w-full border-line-strong bg-surface px-3.5 py-2.5" : "-ml-[11px] w-[calc(100%+11px)] border-transparent bg-transparent px-2.5 py-1 hover:border-line-strong focus:bg-surface",
        className,
      )}
    />
  );
}

/* ───────────── 날짜·시간 ───────────── */

const dateClass = "min-h-11 min-w-0 rounded-xl border border-line-strong bg-surface px-2.5 py-1.5 text-[16px] tabular";

/** 켜고 끄는 스위치 (기본 체크박스 대신) */
export function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="inline-flex min-h-11 items-center gap-2.5 text-[15px]">
      <span className={clsx("relative h-6.5 w-11 shrink-0 rounded-full transition-colors", checked ? "bg-accent" : "bg-line-strong")}>
        <span className={clsx("absolute top-[3px] left-[3px] size-5 rounded-full bg-white transition-transform", checked && "translate-x-[18px]")} />
      </span>
      {label}
    </button>
  );
}

/** 시작/끝·종일. 할 일은 날짜를 지워 미배치로 돌릴 수 있다 */
function WhenEditor({ item, onUpdate }: { item: Item; onUpdate: (fn: (i: Item) => Item) => void }) {
  if (!item.start) {
    return (
      <Button size="sm" onClick={() => onUpdate((i) => ({ ...i, start: `${TODAY}T00:00`, end: `${TODAY}T23:59`, allDay: true }))}>
        <Plus /> 날짜
      </Button>
    );
  }
  const s = item.start;
  const e = item.end ?? item.start;
  const set = (start: string, end: string, allDay = item.allDay) => {
    const fixedEnd = end < start ? start : end;
    onUpdate((i) => ({ ...i, start, end: fixedEnd, allDay }));
  };
  return (
    <>
      <span className="flex flex-wrap items-center gap-2">
        <input type="date" aria-label="시작 날짜" value={s.slice(0, 10)} onChange={(ev) => ev.target.value && set(`${ev.target.value}${s.slice(10)}`, e)} className={dateClass} />
        {!item.allDay && (
          <input type="time" aria-label="시작 시간" value={s.slice(11, 16)} onChange={(ev) => ev.target.value && set(`${s.slice(0, 10)}T${ev.target.value}`, e)} className={dateClass} />
        )}
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <span aria-hidden className="max-md:hidden">
          –
        </span>
        <input type="date" aria-label="끝 날짜" value={e.slice(0, 10)} onChange={(ev) => ev.target.value && set(s, `${ev.target.value}${e.slice(10)}`)} className={dateClass} />
        {!item.allDay && (
          <input type="time" aria-label="끝 시간" value={e.slice(11, 16)} onChange={(ev) => ev.target.value && set(s, `${e.slice(0, 10)}T${ev.target.value}`)} className={dateClass} />
        )}
      </span>
      <Switch
        label="종일"
        checked={!!item.allDay}
        onChange={(on) => (on ? set(`${s.slice(0, 10)}T00:00`, `${e.slice(0, 10)}T23:59`, true) : set(`${s.slice(0, 10)}T09:00`, `${e.slice(0, 10)}T10:00`, false))}
      />
      {item.kind === "task" && (
        <Button size="sm" variant="ghost" onClick={() => onUpdate((i) => ({ ...i, start: undefined, end: undefined, allDay: undefined }))}>
          미배치로
        </Button>
      )}
    </>
  );
}

/* ───────────── 속성 묶음 ───────────── */

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="pt-[11px] text-[15px] text-muted">{label}</dt>
      <dd className="flex min-h-11.5 min-w-0 flex-wrap items-center gap-2">{children}</dd>
    </>
  );
}

/** 항목 속성 편집: 유형·진행·우선순위·날짜·마감·장소·받은 곳·기다리는 것·태그·관련 위키 */
export function ItemProperties({ item, tags, onUpdate }: { item: Item; tags: Tag[]; onUpdate: (fn: (i: Item) => Item) => void }) {
  const isTask = item.kind === "task";
  const wikiPages = useWikiPages();
  const linked = item.wikiRefs.flatMap((slug) => wikiPages.filter((p) => p.slug === slug));
  const linkable = wikiPages.filter((p) => !item.wikiRefs.includes(p.slug));
  const ownTags = item.tags.flatMap((id) => tags.filter((t) => t.id === id));

  const text = (label: string, key: "waitingFor" | "location" | "from") => (
    <Row label={label}>
      <EditableText label={label} value={item[key]} placeholder="비어 있음" onSave={(v) => onUpdate((i) => ({ ...i, [key]: v || undefined }))} />
    </Row>
  );

  return (
    <dl className="grid grid-cols-[88px_minmax(0,1fr)] items-start gap-x-2.5 gap-y-1.5">
      <Row label="유형">
        <Seg
          label="유형"
          value={item.kind}
          options={[
            ["event", "일정"],
            ["task", "할 일"],
          ]}
          onChange={(kind) => onUpdate((i) => convertKind(i, kind, TODAY))}
        />
      </Row>

      {isTask && (
        <Row label="진행">
          <Dropdown label="진행" value={item.status} options={STATUS_OPTIONS} onChange={(status) => onUpdate((i) => ({ ...i, status }))}>
            {item.status ? <StatusBadge status={item.status} /> : "없음"}
          </Dropdown>
        </Row>
      )}
      {isTask && item.status === "waiting" && text("기다리는 것", "waitingFor")}
      {isTask && (
        <Row label="우선순위">
          <Dropdown label="우선순위" value={item.priority} options={PRIORITY_OPTIONS} onChange={(priority) => onUpdate((i) => ({ ...i, priority }))}>
            {item.priority ? <PriorityBadge p={item.priority} /> : "없음"}
          </Dropdown>
        </Row>
      )}

      <Row label={isTask ? "작업할 날" : "시간"}>
        <WhenEditor item={item} onUpdate={onUpdate} />
      </Row>

      {isTask && (
        <Row label="마감">
          <input type="date" aria-label="마감일" value={item.due ?? ""} onChange={(e) => onUpdate((i) => ({ ...i, due: e.target.value || undefined }))} className={dateClass} />
          {item.due && item.status !== "done" && <Due date={item.due} />}
        </Row>
      )}
      {text("장소", "location")}
      {isTask && text("받은 곳", "from")}

      <Row label="태그">
        <MultiDropdown
          label="태그"
          options={tagOptions(tags)}
          values={item.tags}
          onToggle={(id) => onUpdate((i) => ({ ...i, tags: i.tags.includes(id) ? i.tags.filter((x) => x !== id) : [...i.tags, id] }))}
        >
          {ownTags.length === 0 ? (
            "없음"
          ) : (
            <span className="flex flex-wrap gap-x-3">
              {ownTags.map((t) => (
                <ItemTagChip key={t.id} label={t.label} color={t.color} />
              ))}
            </span>
          )}
        </MultiDropdown>
      </Row>

      <Row label="관련 위키">
        {linked.map((p) => (
          <span key={p.slug} className="inline-flex min-h-11 max-w-full items-center rounded-xl border border-line bg-surface pl-3 text-[15px]">
            <Link href={`/wiki/${p.slug}`} className="min-w-0 underline-offset-3 hover:underline">
              {p.title}
            </Link>
            <IconButton label={`${p.title} 연결 해제`} onClick={() => onUpdate((i) => ({ ...i, wikiRefs: i.wikiRefs.filter((x) => x !== p.slug) }))} className="size-10 [&_svg]:size-4">
              <X />
            </IconButton>
          </span>
        ))}
        {linkable.length > 0 && (
          <Dropdown label="위키 연결" value={undefined} options={wikiOptions(linkable)} onChange={(slug) => onUpdate((i) => ({ ...i, wikiRefs: [...i.wikiRefs, slug!] }))}>
            연결
          </Dropdown>
        )}
      </Row>
    </dl>
  );
}

/** 마감까지 남은 날. 급하면 색과 굵기로 */
export function Due({ date }: { date: string }) {
  const tone = dueTone(date);
  return <span className={clsx("whitespace-nowrap", tone === "danger" && "font-semibold text-danger", tone === "warn" && "font-semibold text-warn", tone === "muted" && "text-muted")}>{dueLabel(date)}</span>;
}

/* ───────────── 하위 항목 ───────────── */

/** 하위 항목: 체크·이름 수정·삭제·추가 (추가하면 단순 작업 → 작업, 다 지우면 단순 작업) */
export function SubItemsEditor({ item, onUpdate }: { item: Item; onUpdate: (fn: (i: Item) => Item) => void }) {
  const [draft, setDraft] = useState("");
  const setSubs = (fn: (s: SubItem[]) => SubItem[]) => onUpdate((i) => withSubItems(i, fn(i.subItems)));
  const add = () => {
    const title = draft.trim();
    if (!title) return;
    setSubs((s) => [...s, { id: `${item.id}-s${Date.now().toString(36)}`, title, done: false }]);
    setDraft("");
  };
  const rowClass = "flex items-center gap-0.5 py-0.5 pr-1 pl-1.5";

  return (
    <ul className={listClass}>
      {item.subItems.map((s) => (
        <li key={s.id} className={rowClass}>
          <button
            type="button"
            role="checkbox"
            aria-checked={s.done}
            aria-label={s.title}
            onClick={() => setSubs((l) => l.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)))}
            className="group grid size-11 shrink-0 place-items-center rounded-xl"
          >
            <span className={clsx("grid size-6 place-items-center rounded-lg border-[1.6px]", s.done ? "border-accent bg-accent text-[#141413]" : "border-muted text-transparent group-hover:text-muted")}>
              <Check className="size-[15px]" strokeWidth={2.6} />
            </span>
          </button>
          <div className="min-w-0 flex-1 pl-2.5">
            <EditableText
              label="하위 항목 이름"
              value={s.title}
              placeholder="이름 없음"
              className={clsx("py-2", s.done && "text-muted line-through")}
              onSave={(v) => v && setSubs((l) => l.map((x) => (x.id === s.id ? { ...x, title: v } : x)))}
            />
          </div>
          <IconButton label={`${s.title} 삭제`} onClick={() => setSubs((l) => l.filter((x) => x.id !== s.id))}>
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
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) add();
          }}
          placeholder="하위 항목 추가"
          aria-label="하위 항목 추가"
          enterKeyHint="done"
          className="min-h-11 min-w-0 flex-1 rounded-xl bg-transparent px-2.5 -outline-offset-2"
        />
      </li>
    </ul>
  );
}

/* ───────────── 삭제 ───────────── */

/** 한 번 누르면 "정말 삭제"로 바뀌고, 다시 누르면 삭제 */
export function DeleteButton({ onDelete }: { onDelete: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 3000);
    return () => window.clearTimeout(t);
  }, [armed]);
  return (
    <Button size="sm" variant="ghost" onClick={() => (armed ? onDelete() : setArmed(true))} className={clsx("-ml-2.5 text-danger", armed && "bg-danger-soft font-semibold")}>
      <Trash2 />
      {armed ? "정말 삭제" : "삭제"}
    </Button>
  );
}
