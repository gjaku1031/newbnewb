import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import { TODAY } from "@/lib/today";
import type { Item, ItemStatus, Points, Priority } from "@/lib/types";

/** 자유 태그 (기본 제공분 — 사용자가 추가·삭제 가능) */
export interface Tag {
  id: string;
  label: string;
  color: string;
}
/** 달성률 % (일정은 null) */
export function progress(i: Item): number | null {
  if (i.kind === "event") return null;
  if (i.subItems.length === 0) return i.status === "done" ? 100 : 0;
  return Math.round((i.subItems.filter((s) => s.done).length / i.subItems.length) * 100);
}

export const PRIORITIES: Priority[] = ["high", "mid", "low"];
export const priorityLabel: Record<Priority, string> = { high: "상", mid: "중", low: "하" };

export const STATUSES: ItemStatus[] = ["todo", "doing", "review", "done"];
export const statusLabel: Record<ItemStatus, string> = { todo: "대기", doing: "진행", review: "리뷰", done: "완료" };

export const POINTS: Points[] = [1, 2, 3, 5, 8];
export const pointsMeaning: Record<Points, string> = { 1: "잠깐", 2: "반나절", 3: "하루", 5: "2~3일", 8: "4일 이상" };

/** 시작날과 끝날. 모르면 undefined */
export const startDay = (i: Item) => i.start?.slice(0, 10);
export const endDay = (i: Item) => i.end?.slice(0, 10);

/** 끝날이 지났는데 끝내지 않은 업무. 리뷰는 내 몫이 끝난 것이라 늦음으로 보지 않는다 */
export function isLate(i: Item, today: string): boolean {
  const end = endDay(i);
  return i.kind === "task" && (i.status === "todo" || i.status === "doing") && !!end && end < today;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/**
 * 창에서 저장할 것: 창을 연 뒤에 고친 칸만. 열어 둔 사이 다른 기기에서 바꾼 칸(상태 등)을 옛 값으로 덮지 않는다.
 * 시작과 끝은 짝이 맞아야 해서 함께 다룬다.
 */
export function edited(now: Item, opened: Item, next: Partial<Item>): Item {
  const dates = !same([next.start, next.end, next.allDay], [opened.start, opened.end, opened.allDay]);
  const isDate = (k: string) => k === "start" || k === "end" || k === "allDay";
  return { ...now, ...Object.fromEntries(Object.entries(next).filter(([k, v]) => (isDate(k) ? dates : !same(v, opened[k as keyof Item])))) };
}

/** 칸반의 완료 칸에는 최근 이만큼의 날에 끝낸 것만 두고, 더 오래된 것은 '지난 업무'에서 찾는다 */
const DONE_DAYS = 7;
export const isPast = (i: Item, today: string) =>
  i.kind === "task" && i.status === "done" && !!i.doneOn && i.doneOn < format(addDays(parseISO(today), 1 - DONE_DAYS), "yyyy-MM-dd");

const plain = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s/g, "");
/** 지난 업무. 최근에 끝낸 순이고, 찾는 글은 제목에서 띄어쓰기와 대소문자를 보지 않고 견준다 */
export const pastTasks = (items: Item[], today: string, query = "") =>
  items.filter((i) => isPast(i, today) && plain(i.title).includes(plain(query))).sort((a, b) => b.doneOn!.localeCompare(a.doneOn!) || byEnd(b, a));

/** 끝날이 가까운 순. 모르는 것은 뒤로 */
export const byEnd = (a: Item, b: Item) => (a.end ?? "9").localeCompare(b.end ?? "9") || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/** 끝날까지 남은 날: [글자, 느낌] */
export function dday(i: Item): [text: string, tone: "plain" | "near" | "late" | "ok" | "unknown"] {
  if (i.status === "done") return ["완료", "ok"];
  const end = endDay(i);
  if (!end) return ["끝날 모름", "unknown"];
  const left = differenceInCalendarDays(parseISO(end), parseISO(TODAY));
  if (left === 0) return ["D-day", "near"];
  if (left > 0) return [`D-${left}`, left <= 2 ? "near" : "plain"];
  return [`D+${-left}`, isLate(i, TODAY) ? "late" : "plain"];
}
