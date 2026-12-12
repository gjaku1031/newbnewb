"use client";

import clsx from "clsx";
import { Check, ChevronDown } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Modal } from "./Sheet";
import { Button } from "./ui";

/** [값, 보일 것]. 보일 것은 글자나 조각(꼬리표 등) */
export type Options<T> = readonly (readonly [value: T, label: ReactNode])[];

interface Look {
  /** 무엇을 고르는지. 버튼의 이름 앞에 붙고 폰 시트의 제목이 된다 */
  label: string;
  /** 버튼 안에 보일 것 (없으면 고른 값) */
  children?: ReactNode;
  /** bare: 표 안처럼 테두리 없이 */
  variant?: "field" | "bare";
  /** 거르기처럼 걸려 있음을 색으로 알릴 때 */
  active?: boolean;
  className?: string;
  /** 목록 아래에 붙일 것 (태그 추가 등) */
  footer?: ReactNode;
}

/**
 * 하나를 고르는 목록. 넓은 화면은 버튼 아래로 펼쳐지고, 폰은 아래에서 시트로 올라온다.
 * 키보드: 버튼에서 Enter·Space·↓로 열고, ↑↓·Home·End·첫 글자로 옮기고, Enter로 고르고, Esc로 닫는다.
 *
 *   <Dropdown label="과목" options={[[1, "1과목"], [2, "2과목"]]} value={subject} onChange={setSubject} />
 */
export function Dropdown<T>({ options, value, onChange, children, ...look }: Look & { options: Options<T>; value: T; onChange: (value: T) => void }) {
  return (
    <Base {...look} options={options} isOn={(v) => v === value} onPick={onChange}>
      {children ?? options.find(([v]) => v === value)?.[1]}
    </Base>
  );
}

/** 여러 개를 고르는 목록. 골라도 닫히지 않는다. onToggle은 누른 값 하나를 받는다 */
export function MultiDropdown<T>({ options, values, onToggle, children, ...look }: Look & { children: ReactNode; options: Options<T>; values: readonly T[]; onToggle: (value: T) => void }) {
  return (
    <Base {...look} multi options={options} isOn={(v) => values.includes(v)} onPick={onToggle}>
      {children}
    </Base>
  );
}

interface Choices<T> {
  options: Options<T>;
  isOn: (value: T) => boolean;
  onPick: (value: T) => void;
  multi?: boolean;
}

function Base<T>({ label, children, variant = "field", active, className, footer, ...choices }: Look & Choices<T>) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          setOpen(true);
        }}
        className={clsx(
          "inline-flex min-h-11 items-center rounded-xl border text-left whitespace-nowrap hover:bg-sunken aria-expanded:border-accent",
          variant === "bare" ? "-ml-1.5 gap-1 border-transparent px-1.5 text-[15px]" : "gap-2 py-1.5 pr-3 pl-3.5 text-[16px] md:min-h-10.5",
          variant === "field" && (active ? "border-accent bg-accent-soft font-semibold text-accent-ink" : "border-line-strong bg-surface"),
          className,
        )}
      >
        <span className="sr-only">{label}: </span>
        <span className="min-w-0 flex-1 truncate">{children}</span>
        <ChevronDown aria-hidden className={clsx("shrink-0 text-muted transition-transform", variant === "bare" ? "size-[15px]" : "size-[18px]", open && "rotate-180")} strokeWidth={1.6} />
      </button>
      {open && <Menu {...choices} label={label} footer={footer} anchor={button} onClose={() => setOpen(false)} />}
    </>
  );
}

function Menu<T>({ label, options, isOn, onPick, multi = false, footer, anchor, onClose }: Choices<T> & { label: string; footer?: ReactNode; anchor: RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const close = () => list.current?.closest("dialog")?.close();
  const items = () => [...list.current!.querySelectorAll<HTMLElement>("[role=option]")];

  useLayoutEffect(() => {
    const dialog = list.current!.closest("dialog")!;
    /** 넓은 화면의 자리: 버튼 바로 아래, 모자라면 위. 폰에서는 이 값을 쓰지 않는다 */
    const place = () => {
      const r = anchor.current!.getBoundingClientRect();
      dialog.style.setProperty("--w", `${Math.max(r.width, 210)}px`);
      const { offsetWidth: w, offsetHeight: h } = dialog;
      const below = r.bottom + 6;
      dialog.style.setProperty("--x", `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`);
      dialog.style.setProperty("--y", `${below + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 6) : below}px`);
    };
    place();
    (list.current!.querySelector<HTMLElement>("[aria-selected=true]") ?? items()[0])?.focus();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const all = items();
    const now = all.indexOf(document.activeElement as HTMLElement);
    let next = { ArrowDown: (now + 1) % all.length, ArrowUp: (now - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (e.key === "Tab" && !multi && !footer) {
      e.preventDefault();
      return close();
    }
    if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const { text, at } = typed.current;
      typed.current = { text: (e.timeStamp - at < 600 ? text : "") + e.key.toLowerCase(), at: e.timeStamp };
      const found = all.findIndex((x) => x.textContent!.trim().toLowerCase().startsWith(typed.current.text));
      if (found >= 0) next = found;
    }
    if (next === undefined) return;
    e.preventDefault();
    all[next]?.focus();
  };

  return (
    <Modal
      aria-label={label}
      returnTo={anchor}
      onClose={onClose}
      className={clsx(
        "fixed overflow-y-auto overscroll-contain bg-surface slide-up",
        "max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-h-[72dvh] max-md:w-full max-md:rounded-t-3xl max-md:px-3 max-md:pt-5 max-md:pb-[max(26px,env(safe-area-inset-bottom))]",
        "md:top-(--y) md:right-auto md:bottom-auto md:left-(--x) md:max-h-[min(430px,80dvh)] md:w-max md:max-w-[340px] md:min-w-(--w) md:rounded-2xl md:border md:p-1.5 md:backdrop:bg-transparent",
      )}
    >
      <p aria-hidden className="px-3.5 pb-2.5 font-serif text-[20px] leading-snug font-medium md:hidden">
        {label}
      </p>
      <div ref={list} role="listbox" aria-label={label} aria-multiselectable={multi || undefined} onKeyDown={onKeyDown} className="flex flex-col gap-0.5">
        {options.map(([value, text], i) => {
          const on = isOn(value);
          return (
            <button
              key={typeof value === "string" || typeof value === "number" ? value : i}
              type="button"
              role="option"
              aria-selected={on}
              tabIndex={-1}
              onClick={() => {
                onPick(value);
                if (!multi) close();
              }}
              className={clsx(
                "flex min-h-13.5 w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-[18px] -outline-offset-2 md:min-h-11 md:text-[16px]",
                on ? "bg-accent-soft font-semibold" : "hover:bg-sunken",
              )}
            >
              <span className="min-w-0 flex-1">{text}</span>
              {on && <Check aria-hidden className="size-5 shrink-0 text-accent-ink" strokeWidth={1.6} />}
            </button>
          );
        })}
      </div>
      {footer}
      {multi && (
        <Button variant="primary" onClick={close} className="mt-3 w-full md:hidden">
          완료
        </Button>
      )}
    </Modal>
  );
}
