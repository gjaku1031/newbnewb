"use client";

import { useEffect, useId, useRef, useState } from "react";
import clsx from "clsx";
import { ArrowUp, Square } from "lucide-react";
import { fieldClass } from "@/components/ui";
import { useListText } from "@/components/useListText";
import { WORK_CHAT_MAX, type Space, type WorkCommand } from "@/lib/workChat";
import { useOptions, type Pick } from "./useWorkChat";

/** 적는 칸. '/'로 시작하면 쓸 수 있는 명령이 위에 뜨고, 아래에서 모델과 effort를 고른다. steps: 단계가 있는 목록을 길게 쓰는 칸 (줄바꿈은 Shift+Enter) */
export function Composer({ space, text, setText, answering, phone, steps, onAsk, onStop }: { steps?: string; space: Space; text: string; setText: (text: string) => void; answering: boolean; phone: boolean; onAsk: (text: string, pick: Pick) => void; onStop: () => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const list = useId();
  const { options, model, effort, choose } = useOptions(space);
  const [at, setAt] = useState(0);
  /** Esc로 닫은 글. 더 적으면 다시 뜬다 */
  const [closed, setClosed] = useState("");

  const change = (t: string) => {
    setText(t);
    setAt(0);
  };
  const lists = useListText(field, text, change);

  const typed = /^\/([\w:-]*)$/.exec(text)?.[1].toLowerCase();
  const found = typed === undefined || closed === text ? [] : (options?.commands ?? []).filter((c) => c.name.toLowerCase().includes(typed)).sort((a, b) => Number(b.name.startsWith(typed)) - Number(a.name.startsWith(typed)));
  const now = Math.min(at, found.length - 1);

  const send = (t: string) => {
    if (!t.trim() || answering) return;
    onAsk(t.trim(), { model: model?.value, effort });
    setText("");
    field.current?.focus();
  };
  /** 뒤에 적을 것이 있는 명령은 적는 칸에 넣고, 없으면 바로 보낸다 */
  const pick = (c: WorkCommand) => {
    if (!c.hint) return send(`/${c.name}`);
    setText(`/${c.name} `);
    field.current?.focus();
  };

  // 폰은 시트가 초점을 준다 (data-autofocus)
  useEffect(() => {
    if (!phone) field.current?.focus({ preventScroll: true });
  }, [phone]);
  const left = WORK_CHAT_MAX - text.length;

  return (
    <div className="relative pt-2">
      {found.length > 0 && (
        <ul id={list} role="listbox" aria-label="명령" className="absolute inset-x-0 bottom-full z-10 max-h-64 overflow-y-auto overscroll-contain rounded-2xl border border-line-strong bg-surface p-1.5 shadow-[0_8px_24px_rgb(0_0_0/0.12)]">
          {found.map((c, i) => (
            <li
              key={c.name}
              id={`${list}-${i}`}
              role="option"
              aria-selected={i === now}
              ref={i === now ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
              // 적는 칸의 초점을 뺏지 않는다
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => pick(c)}
              className={clsx("cursor-pointer rounded-xl px-3 py-2 leading-snug hover:bg-sunken", i === now && "bg-sunken")}
            >
              <span className="font-medium">/{c.name}</span> {c.hint && <span className="text-[14px] break-words text-muted">{c.hint.slice(0, 60)}</span>}
              <span className="line-clamp-2 text-[14px] text-muted">{c.about}</span>
            </li>
          ))}
        </ul>
      )}
      {left < 300 && <p className="pb-1 text-right text-[14px] text-muted">{left}자 더 쓸 수 있어요</p>}
      <div className="flex items-end gap-2">
        <textarea
          ref={field}
          data-autofocus
          rows={steps ? 3 : 1}
          value={text}
          maxLength={WORK_CHAT_MAX}
          onChange={steps ? lists.change : (e) => change(e.target.value)}
          onKeyDown={(e) => {
            // 한글을 조합하는 중의 Enter는 글자를 마치는 것이다 (Safari는 keyCode 229)
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (found.length) {
              const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
              if (by) setAt((now + by + found.length) % found.length);
              else if (e.key === "Enter") pick(found[now]);
              else if (e.key === "Tab") setText(`/${found[now].name} `);
              else if (e.key === "Escape") {
                e.stopPropagation();
                setClosed(text);
              } else return;
              e.preventDefault();
              return;
            }
            // 폰에서는 줄바꿈
            if (e.key !== "Enter" || e.shiftKey || phone) return void (steps && lists.keyDown(e));
            e.preventDefault();
            send(text);
          }}
          role="combobox"
          aria-label={steps ? "에이전트에게 할 말" : "질문"}
          aria-autocomplete="list"
          aria-expanded={found.length > 0}
          aria-controls={found.length ? list : undefined}
          aria-activedescendant={found.length ? `${list}-${now}` : undefined}
          placeholder={steps ?? "질문 적기, /로 명령"}
          className={clsx(fieldClass, "field-sizing-content min-w-0 flex-1 resize-none", steps ? "max-h-[min(280px,34dvh)]" : "max-h-40")}
        />
        {answering ? (
          <button type="button" aria-label="멈추기" title="멈추기" onClick={onStop} className="grid size-12 shrink-0 place-items-center rounded-full bg-btn text-on-btn">
            <Square aria-hidden className="size-4 fill-current" />
          </button>
        ) : (
          <button type="button" aria-label="보내기" title="보내기" onClick={() => send(text)} disabled={!text.trim()} className="grid size-12 shrink-0 place-items-center rounded-full bg-btn text-on-btn disabled:bg-sunken disabled:text-muted">
            <ArrowUp aria-hidden className="size-5" strokeWidth={1.8} />
          </button>
        )}
      </div>
      {/* 목록이 오기 전에도 자리를 비워 두어 적는 칸이 밀리지 않는다 */}
      <div className="flex min-h-10.5 gap-1.5 pt-1.5 max-md:min-h-12.5">
        {options && (
          <select aria-label="모델" value={model?.value ?? ""} onChange={(e) => choose({ model: e.target.value })} className={selectClass}>
            {!model && <option value="">모델</option>}
            {options.models.filter((m) => !m.old).map((m) => <option key={m.value} value={m.value}>{m.name}</option>)}
            <optgroup label="지난 버전">
              {options.models.filter((m) => m.old).map((m) => <option key={m.value} value={m.value}>{m.name}</option>)}
            </optgroup>
          </select>
        )}
        {!!model?.efforts.length && (
          <select aria-label="effort" value={effort ?? ""} onChange={(e) => choose({ effort: e.target.value })} className={selectClass}>
            {!effort && <option value="">effort</option>}
            {model.efforts.map((e) => <option key={e}>{e}</option>)}
          </select>
        )}
      </div>
    </div>
  );
}

const selectClass = "min-h-9 max-w-44 rounded-lg bg-transparent px-2 text-[14px] text-muted hover:bg-sunken hover:text-ink max-md:min-h-11 [&_option]:bg-surface [&_option]:text-ink";
