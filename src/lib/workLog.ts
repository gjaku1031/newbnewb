import { TODAY } from "@/lib/today";
import type { Item, Priority } from "@/lib/types";

/** 업무일지: 10분 칸에 적은 일 → 중요한 순서 → 과 업무일지(글)와 업무일지(hwpx). 화면, Worker, 실행기가 함께 쓴다 */

export const LOG_STATES = ["done", "doing", "plan"] as const;
export type LogState = (typeof LOG_STATES)[number];
export const logStateLabel: Record<LogState, string> = { done: "완료", doing: "진행중", plan: "예정" };

/** 시각은 0시부터 센 분 */
export const DAY_START = 7 * 60;
export const DAY_END = 22 * 60;
export const STEP = 10;

export interface LogEntry {
  id: string;
  start: number;
  end: number;
  text: string;
  state: LogState;
}

/** 하루치 (GET /api/worklogs/:day). entries는 중요한 순서 */
export interface WorkLogDay {
  entries: LogEntry[];
  /** 이날보다 앞에 적은 마지막 날 */
  last: string | null;
  /** 이날 일지를 마지막으로 보낸 때 "YYYY-MM-DDTHH:mm" */
  sentAt: string | null;
  /** 양식의 담당자 칸과 기관 그림(gif, base64). 저장소가 공개라 코드가 아니라 DB에 둔다 */
  writer: string;
  logo: string | null;
}

/** sending: 보내는 중, unknown: 나갔는지 모름 */
export type PartState = "sending" | "sent" | "failed" | "unknown";
export interface LogSend {
  id: string;
  text: PartState;
  file: PartState;
  error?: string;
}

/** 칸반의 대기 가운데 차일업무 후보 */
export interface Waiting {
  title: string;
  start: string | null;
  end: string | null;
  priority: Priority;
}

export interface LogDraftInput {
  /** 중요한 순서 */
  entries: Omit<LogEntry, "id">[];
  waiting: Waiting[];
}

/** 양식에 맞춰 나눈 것. today와 rows는 entries와 순서와 개수가 같다 */
export interface LogDraft {
  groups: { title: string; items: { text: string; sub: string[] }[] }[];
  today: string[];
  rows: string[];
  review: string[];
  next: string[];
}

/** 미리보기에서 고치는 글 */
export interface Papers {
  /** 과 업무일지 */
  team: string;
  today: string;
  rows: { time: string; text: string }[];
  review: string;
  next: string;
}

export const MAX_NEXT = 4;
const pad = (n: number) => String(n).padStart(2, "0");
export const clockOf = (minute: number) => `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
export const spanOf = (e: Pick<LogEntry, "start" | "end">) => `${clockOf(e.start)}~${clockOf(e.end)}`;
export const lengthOf = (minutes: number) => [minutes >= 60 && `${Math.floor(minutes / 60)}시간`, minutes % 60 && `${minutes % 60}분`].filter(Boolean).join(" ");
export const linesOf = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);
export const titleOf = (e: Pick<LogEntry, "text">) => linesOf(e.text)[0] ?? "";
export const byTime = <T extends Pick<LogEntry, "start">>(list: readonly T[]) => [...list].sort((a, b) => a.start - b.start);
export const overlapping = (list: readonly LogEntry[], start: number, end: number, except?: string) => list.find((x) => x.id !== except && x.start < end && x.end > start);

/** 고르지 않았을 때의 상태: 지난 일은 완료, 지금은 진행중, 앞일은 예정 */
export function guessState(day: string, now: string, start: number, end: number): LogState {
  const today = now.slice(0, 10);
  if (day !== today) return day < today ? "done" : "plan";
  const minute = Number(now.slice(11, 13)) * 60 + Number(now.slice(14, 16));
  return end <= minute ? "done" : start > minute ? "plan" : "doing";
}

const RANK: Record<Priority, number> = { high: 0, mid: 1, low: 2 };
/** 칸반의 대기: 중요한 것부터, 같으면 끝날이 가까운 것부터 */
export const waitingOf = (items: readonly Item[]): Waiting[] =>
  items
    .filter((i) => i.kind === "task" && (i.status ?? "todo") === "todo")
    .map((i) => ({ title: i.title, start: i.start?.slice(0, 10) ?? null, end: i.end?.slice(0, 10) ?? null, priority: i.priority ?? ("mid" as const) }))
    .sort((a, b) => RANK[a.priority] - RANK[b.priority] || (a.end ?? "9").localeCompare(b.end ?? "9"));

/* ───────── 기본 규칙으로 나누기 (Claude를 쓰지 못할 때, Claude가 빠뜨린 칸) ───────── */

const OTHER = "기타 업무";
const GROUPS: [title: string, words: RegExp][] = [
  ["외부 슈퍼비전 관련", /슈퍼비전/],
  ["재능기부 봉사활동 관련", /재능기부|봉사/],
  ["경로식당 관련", /경로식당|식자재|급식|취사/],
  ["교육문화 관련", /교육문화|강사|수강|만족도|프로그램|강의실|교실|환불/],
];
/** 받침이 있으면 a, 없으면 b */
const particle = (word: string, a: string, b: string) => {
  const c = word.charCodeAt(word.length - 1);
  return word + (c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? a : b);
};
/** 시작날이 며칠 더 남은 일은 내일 할 일로 고르지 않는다 (금요일에 월요일 것까지) */
const startsSoon = (w: Waiting, today: string) => !w.start || Date.parse(w.start) - Date.parse(today) <= 3 * 86_400_000;

export function draftByRule({ entries, waiting }: LogDraftInput, today = TODAY): LogDraft {
  const groups = new Map<string, LogDraft["groups"][number]>();
  for (const e of entries) {
    const title = GROUPS.find(([, words]) => words.test(e.text))?.[0] ?? OTHER;
    const [first = "", ...sub] = linesOf(e.text);
    const group = groups.get(title) ?? { title, items: [] };
    group.items.push({ text: first + (e.state === "plan" ? " 예정" : e.state === "doing" && !/중$/.test(first) ? " 진행 중" : ""), sub });
    groups.set(title, group);
  }
  const titles = (state: LogState) => entries.filter((e) => e.state === state).map(titleOf);
  const [done, doing] = [titles("done").slice(0, 3), titles("doing")];
  return {
    groups: [...groups.values()].sort((a, b) => Number(a.title === OTHER) - Number(b.title === OTHER)),
    today: entries.map(titleOf),
    rows: entries.map(titleOf),
    review: [done.length ? `${particle(done.join(", "), "을", "를")} 완료함.` : "", doing.length ? `${particle(doing.join(", "), "은", "는")} 진행 중임.` : ""].filter(Boolean),
    next: waiting.filter((w) => startsSoon(w, today)).slice(0, MAX_NEXT).map((w) => w.title),
  };
}

/* ───────── 글로 만들기 ───────── */

/** 번호와 '-'는 한글 양식의 문단 모양이 붙이므로 화면에만 보이고 파일에는 넣지 않는다 */
export const bare = (line: string) => line.replace(/^\s*(\d{1,2}\.\s+|[-•]\s*)/, "").trim();

const teamText = (groups: LogDraft["groups"]) =>
  groups
    .map((g, i) => [`${i + 1}. [${g.title}]`, ...g.items.flatMap((x) => [`- ${bare(x.text)}`, ...x.sub.map((s) => `     → ${s.replace(/^→\s*/, "")}`)])].join("\n"))
    .join("\n");

export function toPapers(entries: Omit<LogEntry, "id">[], draft: LogDraft): Papers {
  const dashed = (list: string[]) => list.map((l) => `- ${bare(l)}`).join("\n");
  return {
    team: teamText(draft.groups),
    today: draft.today.map((l, i) => `${i + 1}. ${bare(l)}`).join("\n"),
    rows: byTime(entries.map((e, i) => ({ start: e.start, time: spanOf(e), text: `${draft.rows[i]} (${logStateLabel[e.state]})` }))).map(({ time, text }) => ({ time, text })),
    review: dashed(draft.review),
    next: dashed(draft.next),
  };
}

/** "261223 일일업무일지.hwpx" */
export const fileNameOf = (day: string) => `${day.slice(2).replaceAll("-", "")} 일일업무일지.hwpx`;
