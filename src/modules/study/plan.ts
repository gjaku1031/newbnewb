import type { Chapter, Overview, PlanStep } from "./types";

/**
 * 회독 계획의 계산 (DOM과 서버를 모르는 것만). 규칙은 docs/STUDY_PLAN.md '회독 계획'.
 * 날마다의 몫은 시작한 날, 단원의 문제 수, 시작할 때 이미 푼 수(before)로 정해지고 바뀌지 않는다. 못 한 것은 그날 것으로 남아 오래된 것부터 한다.
 */

/** 두 회독을 끝내는 날. 다음 날부터 시험까지는 최종 복습 (lastWeek.ts) */
export const PLAN_ENDS = "2027-01-13";
export const ROUNDS = 2;
/** 주말 말고 많이 하는 날 */
const DAYS_OFF = ["2026-12-30", "2027-01-01"];
/** 쉬는 날은 평일의 세 배. 1회독이면 적어도 150문제 */
const OFF_WEIGHT = 3;
const OFF_LEAST = 150;
/** 1회독이 차지하는 몫. 12월 26일에 시작하면 1월 2일까지. 노트와 OX가 있어 2회독보다 조금 크다 */
const FIRST_SHARE = 0.55;
/** 1회독의 과목 순서 */
const ORDER = [4, 3, 5, 8, 1, 2, 6, 7];
/** 회독마다 한 문제에 걸리는 시간(분)의 어림. 노트 5분, OX 2분, 다시 볼 문제 0.7분 */
const MINUTES = [1.2, 0.9];
/** 섞어 풀 때 한 묶음 */
const BUNDLE = 20;

const DAY = 86_400_000;
const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

const WEEK = "일월화수목금토";
/** "12월 21일 월요일" */
export const dateName = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일 ${WEEK[new Date(date).getUTCDay()]}요일`;

/** 많이 하는 날인가 */
const isOff = (date: string) => [0, 6].includes(new Date(date).getUTCDay()) || DAYS_OFF.includes(date);

const sum = <T>(list: T[], of: (x: T) => number) => list.reduce((n, x) => n + of(x), 0);

export interface PlanDay {
  date: string;
  round: number;
  /** 1회독: 그날의 단원 */
  chapters: Chapter[];
  /** 2회독: 그 회독의 몇 번째 문제부터 몇 번째 앞까지 */
  from: number;
  to: number;
}

/** 시작한 날부터 끝나는 날까지, 날마다의 몫 */
export function schedule(chapters: Chapter[], startedOn: string): PlanDay[] {
  const all = sum(chapters, (c) => c.total[0]);
  // 늦게 시작해도 회독마다 하루는 있다
  const dates = Array.from({ length: Math.max(ROUNDS, daysBetween(startedOn, PLAN_ENDS) + 1) }, (_, i) => addDays(startedOn, i));
  const weights = (list: string[]) => sum(list, (d) => (isOff(d) ? OFF_WEIGHT : 1));
  // 1회독의 몫에 가장 가까운 날에서 나눈다
  const gap = (n: number) => Math.abs(weights(dates.slice(0, n)) - weights(dates) * FIRST_SHARE);
  const first = dates.slice(1).reduce((best, _, i) => (gap(i + 1) < gap(best) ? i + 1 : best), 1);
  const result: PlanDay[] = [];

  // 단원은 끊지 않는다. 남은 문제를 남은 날로 나눈 몫에 가장 가까운 단원까지 담는다
  const mineOf = (c: Chapter) => c.total[0] - c.before;
  const queue = chapters.filter((c) => mineOf(c) > 0).sort((a, b) => ORDER.indexOf(a.subject) - ORDER.indexOf(b.subject) || a.no - b.no);
  for (const [i, date] of dates.slice(0, first).entries()) {
    const off = isOff(date);
    const share = (sum(queue, mineOf) * weights([date])) / weights(dates.slice(i, first));
    const mine: Chapter[] = [];
    let n = 0;
    const fits = () => i === first - 1 || !mine.length || (off && n < OFF_LEAST) || n + mineOf(queue[0]) / 2 <= share;
    while (queue.length && fits()) {
      n += mineOf(queue[0]);
      mine.push(queue.shift()!);
    }
    result.push({ date, round: 1, chapters: mine, from: 0, to: n });
  }
  const rest = dates.slice(first);
  const until = (n: number) => Math.ceil((all * weights(rest.slice(0, n))) / weights(rest));
  for (const [i, date] of rest.entries()) result.push({ date, round: 2, chapters: [], from: until(i), to: until(i + 1) });
  return result;
}

/** 하루치에서 아직 안 한 것 */
export interface Part {
  date: string;
  round: number;
  left: number;
  /** 1회독이면 남은 단원 */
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
  /** 오늘 것을 다 하고 더 할 때의 다음 것. 두 회독이 모두 끝났으면 null */
  more: PlanStep | null;
  /** 회독마다 푼 문제 수와 시작하는 날 */
  rounds: { done: number; from: string }[];
  all: number;
}

function stepOf(part: Part): PlanStep {
  const [c] = part.chapters;
  if (!c) return { kind: "mix", round: part.round, count: part.left < BUNDLE * 1.5 ? part.left : BUNDLE };
  const place = { subject: c.subject, chapter: c.no };
  // 그 단원의 문제를 하나라도 풀었으면 노트와 OX는 지나간 것으로 본다
  if (c.hasNote && c.left === c.total[0] && !c.quizDone) return { kind: c.noteDone ? "quiz" : "note", ...place };
  return { kind: "chapter", ...place };
}

const minutesOf = (p: Part) => p.left * MINUTES[p.round - 1] + sum(p.chapters, (c) => (c.hasNote && c.left === c.total[0] ? (c.noteDone ? 0 : 5) + (c.quizDone ? 0 : 2) : 0));

export function agenda({ plan, chapters, today }: Pick<Overview, "plan" | "chapters" | "today">): Agenda | null {
  if (!plan) return null;
  const all = sum(chapters, (c) => c.total[0]);
  const done = (round: number) => (round < plan.round ? all : round > plan.round ? 0 : all - sum(chapters, (c) => c.left));
  const days = schedule(chapters, plan.startedOn);
  const every = days.map((d): Part => {
      if (d.round > 1) return { date: d.date, round: d.round, chapters: [], left: Math.max(0, d.to - Math.max(d.from, done(d.round))) };
      // 2회독이 시작됐으면 left는 2회독의 것이다
      const mine = plan.round > 1 ? [] : d.chapters.filter((c) => c.left);
      return { date: d.date, round: 1, chapters: mine, left: sum(mine, (c) => c.left) };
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
    rounds: Array.from({ length: ROUNDS }, (_, i) => ({ done: done(i + 1), from: days.find((d) => d.round === i + 1)!.date })),
    all,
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
