import { examOfQuestion } from "./exams";
import type { Addition, Chapter, Freq, Scope, Subject } from "./types";

/** 화면의 계산 (DOM과 서버를 모르는 것만) */

export const FREQS: Freq[] = [0, 3, 4];

/** 고른 범위의 문제 수 */
export const countIn = (chapters: Chapter[], scope: Scope, freq: Freq, kind: "total" | "wrong") =>
  chapters
    .filter((c) => scope.kind === "all" || (c.subject === scope.subject && (scope.kind === "subject" || c.no === scope.chapter)))
    .reduce((n, c) => n + c[kind][FREQS.indexOf(freq)], 0);

/** 시험일까지 남은 날 (한국 날짜 기준). 2027년 제25회 */
export const EXAM = "2027-01-16";
export const daysLeft = (now: Date) => Math.round((Date.parse(EXAM) - Date.parse(new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10))) / 86_400_000);

/* ───────── 성취도 ───────── */

export const percent = (c: { seen: number; right: number }) => (c.seen ? Math.round((c.right / c.seen) * 100) : 0);

/** 단계를 매기는 데 필요한 문제 수 */
export const ENOUGH = 5;
export const LEVELS = ["더 풀기", "부족", "보통", "잘함", "완성"];
export function level(c: Chapter) {
  if (!c.seen || c.seen < Math.min(ENOUGH, c.total[0])) return 0;
  const p = percent(c);
  return p < 45 ? 1 : p < 65 ? 2 : p < 85 ? 3 : 4;
}

/** 단계가 매겨진 단원 중 '완성'이 아닌 것, 정답률 낮은 순 */
export const weakest = (chapters: Chapter[]) => chapters.filter((c) => [1, 2, 3].includes(level(c))).sort((a, b) => percent(a) - percent(b));

/** 과목 점수를 어림하는 데 필요한 문제 수. 과목마다 25점 */
const ENOUGH_FOR_SCORE = 10;
export function score(subjects: Subject[], chapters: Chapter[]) {
  const points = subjects.map((s) => {
    const mine = chapters.filter((c) => c.subject === s.id);
    const seen = mine.reduce((n, c) => n + c.seen, 0);
    return seen < ENOUGH_FOR_SCORE ? null : (mine.reduce((n, c) => n + c.right, 0) / seen) * 25;
  });
  const periods = [1, 2, 3].map((period) => {
    const mine = subjects.flatMap((s, i) => (s.period === period ? [points[i]] : []));
    return { period, max: mine.length * 25, points: mine.includes(null) ? null : Math.round(mine.reduce<number>((n, p) => n + p!, 0)) };
  });
  const missing = points.filter((p) => p === null).length;
  return { periods, missing, all: missing ? null : periods.reduce((n, p) => n + p.points!, 0) };
}

/* ───────── 섞인 선택지와 책의 글 ───────── */

const CIRCLES = "①②③④⑤";

/** 책의 글에 나오는 ①~⑤를 화면에 놓인 번호로 바꾼다. order: 원래 번호를 화면 순서대로 나열한 것 */
export function renumber(text: string, order: number[]) {
  // ②③처럼 붙어 있으면 바꾼 뒤 작은 번호부터
  return text.replace(/[①-⑤]+/g, (run) => [...run].map((c) => CIRCLES[order.indexOf(CIRCLES.indexOf(c))]).sort().join(""));
}

/** 책 해설의 줄. 선택지마다 한 줄씩 적힌 곳은 화면에 놓인 번호 순서로 다시 늘어놓는다 */
export function bookLines(explanation: string, order: number[]) {
  const lines = renumber(explanation, order).split("\n").filter((l) => l.trim());
  const sorted: string[] = [];
  for (let i = 0; i < lines.length; ) {
    let end = i;
    while (end < lines.length && CIRCLES.includes(lines[end][0])) end++;
    if (end === i) sorted.push(lines[i++]);
    else {
      sorted.push(...lines.slice(i, end).sort((a, b) => a.charCodeAt(0) - b.charCodeAt(0)));
      i = end;
    }
  }
  return sorted;
}

/** "24-06-06" → "24회 6번", 올린 시험의 "x1-2-3-15" → "15번" */
export const roundOf = (id: string) => (examOfQuestion(id) ? `${id.split("-")[3]}번` : `${Number(id.slice(0, 2))}회 ${Number(id.slice(6))}번`);

/** 고른 과목. 시험을 바꿔 없는 과목이 되었으면 첫 과목 */
export const subjectIn = ({ subjects }: { subjects: Subject[] }, id: number | undefined) => (subjects.find((s) => s.id === id) ?? subjects[0]).id;

/* ───────── 내가 더한 설명 ───────── */

/** 강조와 각주 표시를 걷어 낸 글 */
export const plain = (text: string) => text.replace(/==(.+?)==/g, "$1").replace(/\[\[\w+\]\]/g, "");

/**
 * 더한 설명이 지금 어느 줄 아래에 오는지. 노트를 다시 만들면 줄 번호가 밀리므로 글이 같은 줄을 찾는다.
 * 글이 바뀌었거나 없어졌으면 rest(맨 끝)로 보낸다 — 번호만 같은 엉뚱한 줄에 붙이지 않는다.
 */
export function placeAdds(adds: Addition[], lines: { id: string; text: string }[]) {
  const at: Record<string, Addition[]> = {};
  const rest: Addition[] = [];
  if (!adds.length) return { at, rest };
  // 표시를 걷는 일은 줄마다 한 번만: 설명마다 되풀이하면 큰 노트에서 Worker의 CPU 10ms를 넘긴다
  const byText = new Map<string, typeof lines>();
  for (const l of lines) {
    const key = plain(l.text);
    byText.set(key, [...(byText.get(key) ?? []), l]);
  }
  for (const add of adds) {
    const same = (add.lineText !== null && byText.get(plain(add.lineText))) || [];
    const line = same.find((l) => l.id === add.line) ?? (same.length === 1 ? same[0] : undefined);
    if (line) (at[line.id] ??= []).push(add);
    else rest.push(add);
  }
  return { at, rest };
}
