"use client";

import { useCallback, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import clsx from "clsx";
import { byTime, clockOf, DAY_END, DAY_START, lengthOf, linesOf, logStateLabel, overlapping, spanOf, STEP, type LogEntry, type LogState } from "@/lib/workLog";

export interface Range {
  start: number;
  end: number;
}
export interface TimeTableHandle {
  /** 이 시각이 맨 위쯤 오게 */
  show: (minute: number) => void;
}

/** 한 칸(10분)의 높이 */
const CELL = 20;
const CELLS = (DAY_END - DAY_START) / STEP;
const yOf = (minute: number) => ((minute - DAY_START) / STEP) * CELL;
const place = ({ start, end }: Range) => ({ top: yOf(start), height: yOf(end) - yOf(start) + 1 });
/** 시각 글자가 있는 왼쪽 자리 */
const GUTTER = 66;

/** 끄는 동안의 값. 화면에는 live의 범위만 보인다 */
interface Drag {
  mode: "new" | "move" | "resize";
  entry?: LogEntry;
  pointer: number;
  /** 누른 칸 */
  from: number;
  x0: number;
  y0: number;
  y: number;
  /** 다른 업무에 닿지 않고 늘릴 수 있는 끝 */
  low: number;
  high: number;
  range: Range;
  /** 손가락은 길게 눌러야 시작한다 */
  live: boolean;
  moved: boolean;
  timer?: number;
}

const blockClass: Record<LogState, string> = {
  done: "border-surface bg-ok-soft",
  doing: "border-surface bg-accent-soft",
  plan: "border-dashed border-line-strong bg-surface",
};
const labelClass: Record<LogState, string> = { done: "text-ok", doing: "text-accent-ink", plan: "text-muted" };

/** 07:00부터 22:00까지 10분 칸. 빈 칸을 끌면 새로 적고, 적은 것은 끌어 옮기고, 아래 끝을 끌면 길이가 바뀐다 */
export function TimeTable({
  ref,
  entries,
  selected,
  selectedId,
  now,
  onNew,
  onOpen,
  onChange,
  onStart,
}: {
  ref?: Ref<TimeTableHandle>;
  entries: readonly LogEntry[];
  /** 적고 있는 범위 */
  selected: Range | null;
  selectedId?: string;
  /** 지금 시각 줄 (분). 오늘이 아니면 null */
  now: number | null;
  onNew: (range: Range) => void;
  onOpen: (entry: LogEntry) => void;
  onChange: (entry: LogEntry, range: Range) => void;
  /** 끌기 전에. false면 시작하지 않는다 (적던 것을 저장할 수 없을 때) */
  onStart: (entry?: LogEntry) => boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [live, setLive] = useState<Range | null>(null);

  useImperativeHandle(ref, () => ({ show: (minute) => box.current?.scrollTo({ top: Math.max(0, yOf(minute - 30)) }) }), []);

  // 적는 칸이 폰의 시트나 스크롤에 가려지지 않게
  const [start, end] = [selected?.start, selected?.end];
  useLayoutEffect(() => {
    const scroller = box.current;
    if (start === undefined || end === undefined || !scroller) return;
    const sheet = scroller.closest("dialog")?.querySelector<HTMLElement>("[data-log-sheet]");
    const view = scroller.getBoundingClientRect();
    const covered = sheet && getComputedStyle(sheet).position === "absolute" ? Math.max(0, view.bottom - sheet.getBoundingClientRect().top) : 0;
    const [top, bottom] = [yOf(start), yOf(start) + Math.min(yOf(end) - yOf(start), 70)];
    const room = view.height - covered;
    if (top < scroller.scrollTop) scroller.scrollTo({ top: top - 20 });
    else if (bottom + 24 > scroller.scrollTop + room) scroller.scrollTo({ top: bottom + 24 - room });
  }, [start, end]);

  const cellAt = useCallback((y: number) => DAY_START + Math.max(0, Math.min(CELLS - 1, Math.floor((y - area.current!.getBoundingClientRect().top) / CELL))) * STEP, []);

  const update = () => {
    const d = drag.current;
    if (!d?.live) return;
    const at = cellAt(d.y);
    if (d.mode === "new") d.range = { start: Math.max(d.low, Math.min(d.from, at)), end: Math.min(d.high, Math.max(d.from, at) + STEP) };
    else if (d.mode === "resize") d.range = { start: d.range.start, end: Math.min(d.high, Math.max(d.range.start + STEP, at + STEP)) };
    else {
      const size = d.entry!.end - d.entry!.start;
      const next = Math.max(DAY_START, Math.min(DAY_END - size, d.entry!.start + at - d.from));
      if (!overlapping(entries, next, next + size, d.entry!.id)) d.range = { start: next, end: next + size };
    }
    setLive(d.range);
  };
  /** 위아래 끝에 가까이 대면 저절로 굴러간다 */
  const roll = () => {
    const d = drag.current;
    if (!d?.live) return;
    const view = box.current!.getBoundingClientRect();
    const by = d.y > view.bottom - 36 ? d.y - view.bottom + 36 : d.y < view.top + 36 ? d.y - view.top - 36 : 0;
    if (by && d.moved) {
      box.current!.scrollTop += by / 4;
      update();
    }
    requestAnimationFrame(roll);
  };
  const begin = () => {
    if (!drag.current) return;
    drag.current.live = true;
    update();
    roll();
  };
  const stop = () => {
    window.clearTimeout(drag.current?.timer);
    drag.current = null;
    setLive(null);
  };
  useEffect(() => () => window.clearTimeout(drag.current?.timer), []);

  const down = (e: React.PointerEvent) => {
    if (e.button || drag.current) return;
    // 누른 것은 칸으로 정한다 (손가락은 옆 업무의 끝에 걸리기 쉽다)
    const from = cellAt(e.clientY);
    const rect = area.current!.getBoundingClientRect();
    const entry = overlapping(entries, from, from + STEP);
    if (entry && e.clientX < rect.left + GUTTER) return;
    if (!onStart(entry)) return;
    const touch = e.pointerType === "touch";
    const nearEnd = entry && entry.end - entry.start > STEP && rect.top + yOf(entry.end) - e.clientY < (touch ? 12 : 7);
    if (!touch) e.preventDefault();
    drag.current = {
      mode: entry ? (nearEnd ? "resize" : "move") : "new",
      entry,
      pointer: e.pointerId,
      from,
      x0: e.clientX,
      y0: e.clientY,
      y: e.clientY,
      low: Math.max(DAY_START, ...entries.filter((x) => x.end <= from).map((x) => x.end)),
      high: Math.min(DAY_END, ...entries.filter((x) => x.start > (entry?.start ?? from)).map((x) => x.start)),
      range: entry ? { start: entry.start, end: entry.end } : { start: from, end: from + STEP },
      live: false,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!touch) return begin();
    drag.current.timer = window.setTimeout(() => {
      begin();
      navigator.vibrate?.(12);
    }, 280);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    d.y = e.clientY;
    if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 6) {
      // 길게 누르기 전에 움직였으면 화면을 굴리는 것이다
      if (!d.live) return stop();
      d.moved = true;
    }
    update();
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    stop();
    if (!d.entry) onNew(d.range);
    else if (!d.moved) onOpen(d.entry);
    else if (d.range.start !== d.entry.start || d.range.end !== d.entry.end) onChange(d.entry, d.range);
  };

  // 끄는 동안에는 손가락으로 화면이 굴러가지 않게. React의 touchmove는 막을 수 없는 방식으로 붙는다
  const hold = useEffectEvent((e: TouchEvent) => drag.current?.live && e.preventDefault());
  useEffect(() => {
    const el = box.current!;
    const listen = (e: TouchEvent) => hold(e);
    el.addEventListener("touchmove", listen, { passive: false });
    return () => el.removeEventListener("touchmove", listen);
  }, []);

  const shown = live ?? selected;
  return (
    <div ref={box} data-log-scroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-line">
      <div
        className="relative cursor-crosshair touch-pan-y select-none [-webkit-touch-callout:none]"
        style={{ height: CELLS * CELL + 11 }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={stop}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div ref={area} data-testid="timetable" className="absolute inset-x-0 top-2.5 bottom-0">
          <div aria-hidden className="absolute inset-y-0 right-0 border-l border-line" style={{ left: GUTTER, background: GRID }} />
          <div aria-hidden>
            {Array.from({ length: CELLS / 3 + 1 }, (_, i) => (
              <span
                key={i}
                className={clsx("absolute left-0 -mt-[9px] w-14 text-right leading-5 tabular", i % 2 ? "text-[13px] text-muted" : "text-[15px] font-semibold")}
                style={{ top: i * 3 * CELL }}
              >
                {clockOf(DAY_START + i * 30)}
              </span>
            ))}
          </div>
          {byTime(entries).map((e) => (
            <Block key={e.id} entry={e} on={e.id === selectedId} onOpen={() => onStart(e) && onOpen(e)} />
          ))}
          {now !== null && now >= DAY_START && now < DAY_END && <div aria-hidden className="pointer-events-none absolute right-0 left-[60px] z-[1] h-0.5 bg-accent" style={{ top: yOf(now) }} />}
          {shown && (
            <div
              className="pointer-events-none absolute right-2.5 left-[70px] z-[3] overflow-hidden rounded-[9px] border-2 border-accent bg-accent/22 px-2.5 text-[13px] leading-[17px] font-semibold text-accent-ink tabular"
              style={place(shown)}
            >
              {spanOf(shown)} ({lengthOf(shown.end - shown.start)})
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const line = (color: string, cells: number) => `linear-gradient(${color} 1px, transparent 1px) 0 0 / 100% ${cells * CELL}px`;
const GRID = [line("var(--line-strong)", 6), line("var(--line)", 3), line("var(--sunken)", 1)].join(", ");

function Block({ entry, on, onOpen }: { entry: LogEntry; on: boolean; onOpen: () => void }) {
  const cells = (entry.end - entry.start) / STEP;
  const tall = cells > 2;
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${clockOf(entry.start)}부터 ${clockOf(entry.end)}, ${entry.text}, ${logStateLabel[entry.state]}`}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        onOpen();
      }}
      className={clsx(
        "absolute right-2.5 left-[70px] flex cursor-grab gap-2.5 overflow-hidden rounded-[9px] border px-2.5",
        tall ? "py-[7px] text-[15px] leading-[21px]" : cells > 1 ? "py-2.5 text-[15px] leading-[18px]" : "text-[14px] leading-[18px]",
        blockClass[entry.state],
        on && "z-[2] outline-2 outline-accent-ink",
      )}
      style={place(entry)}
    >
      <p className={clsx("min-w-0 flex-1 overflow-hidden", !tall && "text-ellipsis whitespace-nowrap")}>
        {tall && <small className="block text-[13px] leading-[18px] text-muted tabular">{spanOf(entry)}</small>}
        {tall ? (
          <span className="[display:-webkit-box] overflow-hidden whitespace-pre-line [-webkit-box-orient:vertical]" style={{ WebkitLineClamp: Math.max(1, Math.floor((cells * CELL - 32) / 21)) }}>
            {entry.text}
          </span>
        ) : (
          linesOf(entry.text).join(" ")
        )}
      </p>
      <b className={clsx("shrink-0 text-[13px] font-semibold", labelClass[entry.state])}>{logStateLabel[entry.state]}</b>
      <i aria-hidden className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize" />
    </div>
  );
}
