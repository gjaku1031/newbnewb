import { addDays, differenceInCalendarDays, format, isSameMonth, parseISO, startOfMonth, startOfWeek } from "date-fns";
import type { Item } from "@/lib/types";

/** 캘린더에 그릴 항목. 업무의 한쪽 날짜가 '모름'이면 아는 날 하루로 그리고, 모르는 쪽 끝을 점선으로 둔다 */
export type CalItem = Item & { start: string; end: string; openStart: boolean; openEnd: boolean };

/** 날짜를 둘 다 모르면 캘린더에 나오지 않는다 */
export const asCal = (i: Item): CalItem[] => {
  const [start, end] = [i.start ?? i.end, i.end ?? i.start];
  return start && end ? [{ ...i, start, end, openStart: i.kind === "task" && !i.start, openEnd: i.kind === "task" && !i.end }] : [];
};

export const dateKey = (d: Date) => format(d, "yyyy-MM-dd");

/** 달력에 그릴 주들 (일요일 시작, 이 달이 걸치는 5~6주) */
export function weeksOf(month: Date): string[][] {
  const first = startOfWeek(startOfMonth(month), { weekStartsOn: 0 });
  const count = isSameMonth(addDays(first, 35), month) ? 6 : 5;
  return Array.from({ length: count }, (_, w) => Array.from({ length: 7 }, (_, d) => dateKey(addDays(first, w * 7 + d))));
}

/** 하루에 걸친 항목: 종일 먼저, 그다음 시작 시각 순 */
export const itemsOn = (items: CalItem[], day: string) =>
  items.filter((i) => startDay(i) <= day && endDay(i) >= day).sort((a, b) => Number(!!b.allDay) - Number(!!a.allDay) || a.start.localeCompare(b.start));

/** 드래그 id: item:i6 (여러 주에 걸친 막대는 item:i6:w2), 드롭 id: day:2026-10-30 */
export const dragItemId = (dragId: string) => dragId.split(":")[1];

export function parseDropDate(overId: string): string | null {
  if (!overId.startsWith("day:")) return null;
  return overId.split(":")[1];
}

/** 시작/끝 날짜 (YYYY-MM-DD) */
export const startDay = (i: { start: string }) => i.start.slice(0, 10);
export const endDay = (i: { end: string }) => i.end.slice(0, 10);
export const isMultiDay = (i: { start: string; end: string }) => endDay(i) > startDay(i);

export type Edge = "start" | "end";

/** 좌/우 끝을 끌어 기간 바꾸기: 시작이 끝을 넘거나 끝이 시작보다 앞서지 않게 막는다 */
export function applyResize<T extends { start: string; end: string }>(i: T, edge: Edge, date: string): T {
  if (edge === "start") {
    const d = date > endDay(i) ? endDay(i) : date;
    return { ...i, start: d + i.start.slice(10) };
  }
  const d = date < startDay(i) ? startDay(i) : date;
  return { ...i, end: d + i.end.slice(10) };
}

/** 기간은 유지한 채 n일 이동. 모르는 날짜는 모르는 채로 */
export function shiftItem(i: Item, days: number): Item {
  const mv = (iso: string | null) => iso && format(addDays(parseISO(iso.slice(0, 10)), days), "yyyy-MM-dd") + iso.slice(10);
  return { ...i, start: mv(i.start), end: mv(i.end) };
}

export const daysBetween = (from: string, to: string) => differenceInCalendarDays(parseISO(to), parseISO(from));

/** 화면 좌표 아래에 있는 날짜 칸(data-date) 찾기 */
export function dateAtPoint(x: number, y: number): string | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const d = (el as HTMLElement).dataset?.date;
    if (d) return d;
  }
  return null;
}
