"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";
import { MultiDropdown, type Options } from "@/components/Dropdown";
import { KIND_OPTIONS, STATUS_OPTIONS, tagOptions } from "@/components/item/options";
import { Button, fieldClass, smallClass } from "@/components/ui";
import { addTag, removeTag } from "@/lib/itemStore";
import type { Tag } from "@/lib/items";
import type { DisplayKind, ItemStatus } from "@/lib/types";

/** 숨긴 것들. 비어 있으면 모두 보인다 */
export interface Hidden {
  kinds: ReadonlySet<DisplayKind>;
  status: ReadonlySet<ItemStatus>;
  tags: ReadonlySet<string>;
}
export const NOTHING_HIDDEN: Hidden = { kinds: new Set(), status: new Set(), tags: new Set() };

const flip = <T,>(set: ReadonlySet<T>, v: T): ReadonlySet<T> => {
  const next = new Set(set);
  if (!next.delete(v)) next.add(v);
  return next;
};

/** 유형·진행·태그를 골라 보기 + 완료 숨기기. 목록에는 '보이는 것'에 체크가 붙는다 */
export function Filters({ tags, hidden, onChange }: { tags: Tag[]; hidden: Hidden; onChange: (next: Hidden) => void }) {
  const hideDone = hidden.status.has("done");
  return (
    <>
      <Filter label="유형" options={KIND_OPTIONS} hidden={hidden.kinds} onChange={(kinds) => onChange({ ...hidden, kinds })} />
      <Filter label="진행" options={STATUS_OPTIONS} hidden={hidden.status} onChange={(status) => onChange({ ...hidden, status })} />
      <Filter
        label="태그"
        options={tagOptions(tags)}
        hidden={hidden.tags}
        onChange={(next) => onChange({ ...hidden, tags: next })}
        footer={<TagEditor tags={tags} onRemove={(id) => hidden.tags.has(id) && onChange({ ...hidden, tags: flip(hidden.tags, id) })} />}
      />
      <button
        type="button"
        aria-pressed={hideDone}
        onClick={() => onChange({ ...hidden, status: flip(hidden.status, "done") })}
        className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-line-strong px-3.5 text-[15px] whitespace-nowrap hover:bg-sunken aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:font-semibold aria-pressed:text-accent-ink md:min-h-10.5"
      >
        완료 숨기기
      </button>
    </>
  );
}

function Filter<T extends string>({ label, options, hidden, onChange, footer }: { label: string; options: Options<T>; hidden: ReadonlySet<T>; onChange: (hidden: ReadonlySet<T>) => void; footer?: React.ReactNode }) {
  const shown = options.map(([v]) => v).filter((v) => !hidden.has(v));
  const filtered = shown.length < options.length;
  return (
    <MultiDropdown label={`보일 ${label}`} className="shrink-0" options={options} values={shown} onToggle={(v) => onChange(flip(hidden, v))} active={filtered} footer={footer}>
      {filtered ? `${label} ${shown.length}/${options.length}` : label}
    </MultiDropdown>
  );
}

/** 태그 목록 아래: 새 태그 만들기와 지우기 */
function TagEditor({ tags, onRemove }: { tags: Tag[]; onRemove: (id: string) => void }) {
  const [label, setLabel] = useState("");
  const [color, setColor] = useState(randomColor);
  const name = useRef<HTMLInputElement>(null);
  const add = () => {
    const text = label.trim();
    if (text) {
      addTag(text, color);
      setLabel("");
      setColor(randomColor());
    }
    name.current!.focus();
  };
  return (
    <div className="mt-1.5 border-t border-line px-1.5 pt-2.5 pb-1">
      <p className={smallClass}>태그 추가·삭제</p>
      <div className="my-1.5 flex items-center gap-2">
        <input type="color" aria-label="태그 색" value={color} onChange={(e) => setColor(e.target.value)} className="size-11 shrink-0 cursor-pointer rounded-xl bg-transparent" />
        <input
          ref={name}
          aria-label="태그 이름"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && add()}
          placeholder="태그 이름"
          className={`${fieldClass} min-w-0 flex-1`}
        />
        <Button size="sm" onClick={add}>
          추가
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {tags.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-label={`${t.label} 태그 삭제`}
            onClick={() => {
              onRemove(t.id);
              removeTag(t.id);
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line pr-2.5 pl-3 text-[15px] hover:bg-sunken"
          >
            {t.label}
            <X aria-hidden className="size-4 text-muted" strokeWidth={1.6} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** 새 태그의 첫 색 (색 고르기로 바꿀 수 있다): 차분한 채도의 아무 색 */
function randomColor() {
  const hue = Math.floor(Math.random() * 360);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    const value = 0.5 - 0.17 * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}
