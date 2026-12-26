"use client";

import { useRef, useState } from "react";
import clsx from "clsx";
import { Plus } from "lucide-react";
import { TODAY } from "@/lib/today";
import { fmt } from "@/lib/date";
import { Bar, dropClass, DropZone } from "./items";
import { applyResize, dateAtPoint, endDay, startDay, weeksOf, type CalItem, type Edge } from "./model";

export const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
type Resizing = { id: string; edge: Edge; date: string } | null;

/** 넓은 화면의 월 보기 — 항목마다 막대 한 줄. 빈 날을 누르면 새로 만든다 */
export function MonthGrid({
  month,
  items,
  selection,
  hot,
  newLabel,
  onSelect,
  onHot,
  onResize,
  onCreateAt,
}: {
  month: Date;
  /** 캘린더에 놓인(보이는) 항목 */
  items: CalItem[];
  selection: string | null;
  hot: string | null;
  /** 빈 날을 누르면 만드는 것 */
  newLabel: string;
  onSelect: (id: string) => void;
  onHot: (id: string | null) => void;
  onResize: (id: string, edge: Edge, date: string) => void;
  /** 그 날짜로 새 항목 만들기 */
  onCreateAt: (date: string) => void;
}) {
  const [resizing, setResizing] = useState<Resizing>(null);
  const latest = useRef<Resizing>(null);
  const monthKey = fmt(month, "yyyy-MM");

  // 끝을 끄는 중이면 미리보기로 반영
  const shown = resizing ? items.map((i) => (i.id === resizing.id ? applyResize(i, resizing.edge, resizing.date) : i)) : items;

  const startResize = (i: CalItem, edge: Edge) => {
    const init = { id: i.id, edge, date: edge === "start" ? startDay(i) : endDay(i) };
    latest.current = init;
    setResizing(init);

    const move = (pe: PointerEvent) => {
      const d = dateAtPoint(pe.clientX, pe.clientY);
      if (d && latest.current && d !== latest.current.date) {
        latest.current = { ...latest.current, date: d };
        setResizing(latest.current);
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      // 손을 뗀 자리가 막대나 빈 날이어도 누른 것이 되지 않게, 바로 이어지는 click을 삼킨다
      const swallow = (e: MouseEvent) => e.stopPropagation();
      window.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }));
      const r = latest.current;
      latest.current = null;
      setResizing(null);
      if (r) onResize(r.id, r.edge, r.date);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  return (
    <div className={clsx("overflow-hidden rounded-card border border-line bg-surface", resizing && "cursor-ew-resize select-none")}>
      <WeekdayRow />
      {weeksOf(month).map((week, wi) => {
        const [first, last] = [week[0], week[6]];
        // 이 주에 걸친 항목 → 줄(lane) 배정
        const laneEnds: number[] = [];
        const bars = shown
          .filter((i) => startDay(i) <= last && endDay(i) >= first)
          .sort((a, b) => startDay(a).localeCompare(startDay(b)) || endDay(b).localeCompare(endDay(a)) || a.start.localeCompare(b.start))
          .map((i) => {
            const from = startDay(i) < first ? 0 : week.indexOf(startDay(i));
            const to = endDay(i) > last ? 6 : week.indexOf(endDay(i));
            let lane = laneEnds.findIndex((end) => end < from);
            if (lane === -1) lane = laneEnds.length;
            laneEnds[lane] = to;
            return { i, from, to, lane, capLeft: startDay(i) >= first, capRight: endDay(i) <= last };
          });

        return (
          <div
            key={first}
            className="grid min-h-28 grid-cols-[repeat(7,minmax(0,1fr))] content-start gap-y-[3px] border-t border-line pb-2.5"
            style={{ gridTemplateRows: ["34px", ...laneEnds.map(() => "auto"), "minmax(8px, 1fr)"].join(" ") }}
          >
            {/* 배경 칸 (드롭 영역 + 좌표→날짜) */}
            {week.map((day, c) => (
              <DropZone
                key={`bg-${day}`}
                id={`day:${day}`}
                date={day}
                onClick={() => onCreateAt(day)}
                style={{ gridColumn: c + 1, gridRow: "1 / -1" }}
                className={clsx("-mb-2.5 cursor-pointer", c !== 0 && "border-l border-line", !day.startsWith(monthKey) && "bg-sunken/45", resizing?.date === day && dropClass)}
              />
            ))}

            {/* 날짜 숫자 */}
            {week.map((day, c) => (
              <div
                key={`h-${day}`}
                style={{ gridColumn: c + 1, gridRow: 1 }}
                className="group/day pointer-events-none relative z-[1] flex items-center justify-between py-[3px] pr-0.5 pl-[3px] text-[14px] tabular"
              >
                <span
                  className={clsx(
                    "grid h-7 min-w-7 place-items-center rounded-full px-[5px] whitespace-nowrap",
                    day === TODAY ? "bg-accent font-semibold text-[#141413]" : !day.startsWith(monthKey) && "text-muted",
                  )}
                >
                  {day.endsWith("-01") ? fmt(day, "M월 d일") : Number(day.slice(8))}
                </span>
                <button
                  type="button"
                  aria-label={`${fmt(day, "M월 d일")}에 새 ${newLabel}`}
                  onClick={() => onCreateAt(day)}
                  className="pointer-events-auto grid h-7.5 w-8 place-items-center rounded-lg text-muted opacity-0 hover:bg-sunken hover:opacity-100 focus-visible:opacity-100"
                >
                  <Plus className="size-4" strokeWidth={1.6} />
                </button>
              </div>
            ))}

            {bars.map(({ i, from, to, lane, capLeft, capRight }) => (
              <div key={`bar-${i.id}`} style={{ gridColumn: `${from + 1} / ${to + 2}`, gridRow: lane + 2 }} className={clsx("z-[1]", capLeft && "pl-1", capRight && "pr-1")}>
                <Bar item={i} dragId={`item:${i.id}:w${wi}`} capLeft={capLeft} capRight={capRight} hot={hot === i.id} selected={selection === i.id} onSelect={() => onSelect(i.id)} onHot={onHot} onResizeStart={(edge) => startResize(i, edge)} />
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

export const WeekdayRow = () => (
  <div aria-hidden className="grid grid-cols-7 text-center text-[14px] text-muted">
    {WEEKDAYS.map((w) => (
      <span key={w} className="py-[9px]">
        {w}
      </span>
    ))}
  </div>
);
