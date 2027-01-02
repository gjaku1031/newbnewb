import type { Chapter, Overview, PlanStep } from "./types";

/**
 * 회독 계획의 계산 (DOM과 서버를 모르는 것만). 규칙은 docs/STUDY_PLAN.md '회독 계획'.
 * 날마다의 몫은 시작한 날, 단원의 문제 수, 시작할 때 이미 푼 수(before)로 정해지고 바뀌지 않는다. 못 한 것은 그날 것으로 남아 오래된 것부터 한다.
 */

/** 모든 문제를 한 번씩 푸는 마지막 날. 다음 날부터 시험까지는 무한 마라톤 */
export const PLAN_ENDS = "2027-01-09";
/** 주말 말고 많이 하는 날 */
const DAYS_OFF = ["2026-12-30", "2027-01-01"];
/** 평일의 몫. 나머지를 쉬는 날에 고르게 나눈다 */
const WEEKDAY = 35;
/** 과목 순서 */
const ORDER = [4, 3, 5, 8, 1, 2, 6, 7];
/** 한 문제에 걸리는 시간(분)의 어림. 노트 5분, OX 2분, 다시 볼 문제 0.7분 */
const MINUTES = 1.2;

const DAY = 86_400_000;
const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
/** 마지막 주의 첫날 */
export const WEEK_STARTS = addDays(PLAN_ENDS, 1);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

const WEEK = "일월화수목금토";
/** "12월 21일 월요일" */
export const dateName = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일 ${WEEK[new Date(date).getUTCDay()]}요일`;

/** 많이 하는 날인가 */
const isOff = (date: string) => [0, 6].includes(new Date(date).getUTCDay()) || DAYS_OFF.includes(date);

const sum = <T>(list: T[], of: (x: T) => number) => list.reduce((n, x) => n + of(x), 0);

/** 남은 문제를 남은 날에 나눌 때 첫날의 몫 */
function shareOf(left: number, dates: string[]) {
  const even = left / dates.length;
  const off = dates.filter(isOff).length;
  // 모두 평일이거나 평일 몫도 다 안 되면 고르게
  if (!off || even <= WEEKDAY) return even;
  return isOff(dates[0]) ? (left - WEEKDAY * (dates.length - off)) / off : WEEKDAY;
}

export interface PlanDay {
  date: string;
  chapters: Chapter[];
  /** 그날의 문제 수 */
  size: number;
}

/** 시작한 날부터 끝나는 날까지, 날마다의 몫 */
export function schedule(chapters: Chapter[], startedOn: string): PlanDay[] {
  // 늦게 시작해도 하루는 있다
  const dates = Array.from({ length: Math.max(1, daysBetween(startedOn, PLAN_ENDS) + 1) }, (_, i) => addDays(startedOn, i));
  const mineOf = (c: Chapter) => c.total[0] - c.before;
  const queue = chapters.filter((c) => mineOf(c) > 0).sort((a, b) => ORDER.indexOf(a.subject) - ORDER.indexOf(b.subject) || a.no - b.no);
  // 단원은 끊지 않는다. 그날의 몫에 가장 가까운 단원까지 담는다
  return dates.map((date, i) => {
    const share = shareOf(sum(queue, mineOf), dates.slice(i));
    const mine: Chapter[] = [];
    let size = 0;
    while (queue.length && (i === dates.length - 1 || !mine.length || size + mineOf(queue[0]) / 2 <= share)) {
      size += mineOf(queue[0]);
      mine.push(queue.shift()!);
    }
    return { date, chapters: mine, size };
  });
}

/** 하루치에서 아직 안 한 것 */
export interface Part {
  date: string;
  left: number;
  /** 남은 단원 */
  chapters: Chapter[];
}

export interface Agenda {
  /** 날마다의 몫과 그중 남은 수 */
  days: (PlanDay & { left: number })[];
  /** 지난 날의 남은 것. 오래된 것부터 */
  late: Part[];
  /** 지난 날과 오늘 것 가운데 남은 것. 오래된 것부터 */
  due: Part[];
  /** due의 문제 수 */
  left: number;
  /** 오늘 푼 것과 남은 것을 더한 수 */
  total: number;
  /** 남은 것에 걸릴 시간(분) */
  minutes: number;
  /** 다음에 할 것. 오늘까지의 것을 다 했으면 null */
  next: PlanStep | null;
  /** 오늘 것을 다 하고 더 할 때의 다음 것. 모든 문제를 풀었으면 null */
  more: PlanStep | null;
  /** 지금까지 푼 문제 수와 모든 문제 수 */
  done: number;
  all: number;
}

/** 아직 한 문제도 안 푼 단원의 노트와 OX부터 하는가. 빼 둔 문제는 푼 것이 아니다 */
export const fromNote = (c: Chapter) => c.hasNote && c.left + c.skipped === c.total[0];

function stepOf(part: Part): PlanStep {
  const [c] = part.chapters;
  const place = { subject: c.subject, chapter: c.no };
  // 그 단원의 문제를 하나라도 풀었으면 노트와 OX는 지나간 것으로 본다
  if (fromNote(c) && !c.quizDone) return { kind: c.noteDone ? "quiz" : "note", ...place };
  return { kind: "chapter", ...place };
}

const minutesOf = (p: Part) => p.left * MINUTES + sum(p.chapters, (c) => (fromNote(c) ? (c.noteDone ? 0 : 5) + (c.quizDone ? 0 : 2) : 0));

export function agenda({ plan, chapters, today }: Pick<Overview, "plan" | "chapters" | "today">): Agenda | null {
  if (!plan) return null;
  const days = schedule(chapters, plan.startedOn);
  const every = days.map((d): Part => {
    const mine = d.chapters.filter((c) => c.left);
    return { date: d.date, chapters: mine, left: sum(mine, (c) => c.left) };
  });
  const parts = every.filter((p) => p.left);
  const due = parts.filter((p) => p.date <= today);
  const ahead = parts.find((p) => p.date > today);
  const left = sum(due, (p) => p.left);
  return {
    days: days.map((d, i) => ({ ...d, left: every[i].left })),
    late: due.filter((p) => p.date < today),
    due,
    left,
    total: left + plan.doneToday,
    minutes: plan.review * 0.7 + sum(due, minutesOf),
    next: plan.review && parts.length ? { kind: "review" } : due.length ? stepOf(due[0]) : null,
    more: due.length ? stepOf(due[0]) : ahead ? stepOf(ahead) : null,
    done: sum(chapters, (c) => c.total[0] - c.left),
    all: sum(chapters, (c) => c.total[0]),
  };
}

/** 밀린 것을 있는 그대로. 엿새 안이면 요일로 부른다 */
export function lateText(late: Part[], today: string) {
  if (!late.length) return null;
  const { date } = late[0];
  const name = daysBetween(date, today) < 7 ? `${WEEK[new Date(date).getUTCDay()]}요일` : dateName(date);
  return `${name} 것${late.length > 1 ? `부터 ${late.length}일치` : ""} ${sum(late, (p) => p.left)}문제가 밀렸어요.`;
}

export const timeText = (minutes: number) => {
  const rounded = Math.max(10, Math.round(minutes / 10) * 10);
  const [h, m] = [Math.floor(rounded / 60), rounded % 60];
  return `${[h && `${h}시간`, m && `${m}분`].filter(Boolean).join(" ")}쯤`;
};
