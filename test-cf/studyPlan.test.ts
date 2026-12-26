import { readdirSync, readFileSync } from "node:fs";
import type { D1Database } from "@cloudflare/workers-types";
import { getPlatformProxy } from "wrangler";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { agenda, lateText, schedule, timeText, type Agenda } from "@/modules/study/plan";
import { DONT_KNOW, type Answer, type Chapter, type PlanRequest, type Session } from "@/modules/study/types";
import * as study from "@/worker/study/service";
import type { Env } from "@/worker/env";
import { holdStatements, testDb } from "./d1";

/** 회독 계획 — 날마다의 몫, 밀림과 앞당김, 회독마다 한 번만 세기. 문제는 모두 지어낸 것이다 */

const ME = "owner";
/** 한국 낮 12시 */
const noon = (date: string) => new Date(`${date}T03:00:00Z`);
const plus = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);

describe("날마다의 몫", () => {
  // 8과목 × 12단원, 단원마다 10~14문제
  const chapters: Chapter[] = Array.from({ length: 96 }, (_, i) => {
    const total = 10 + (i % 5);
    return { subject: Math.floor(i / 12) + 1, no: (i % 12) + 1, title: "", total: [total, 0, 0], wrong: [0, 0, 0], seen: 0, right: 0, hasNote: true, left: total, before: 0, noteDone: false, quizDone: false };
  });
  const all = chapters.reduce((n, c) => n + c.total[0], 0);
  // 많이 하기로 한 주말(12/26, 27)이 지난 뒤에 시작한 계획
  const START = "2026-12-28";
  const days = schedule(chapters, START);
  const size = (d: (typeof days)[number]) => d.to - d.from;
  const sizes = days.map(size);
  /** 1회독의 날 수 */
  const R1 = days.filter((d) => d.round === 1).length;

  /** done: 두 회독을 이어 붙여 앞에서부터 몇 문제를 풀었나 */
  const at = (today: string, done: number, over: Partial<Parameters<typeof agenda>[0]["plan"]> = {}): Agenda => {
    const round = Math.min(2, Math.floor(done / all) + 1);
    let solved = done - (round - 1) * all;
    const order = days.flatMap((d) => d.chapters);
    const left = new Map<Chapter, number>();
    for (const c of order) {
      const n = Math.min(c.total[0], solved);
      solved -= n;
      left.set(c, c.total[0] - n);
    }
    return agenda({ today, chapters: chapters.map((c) => ({ ...c, left: left.get(c)! })), plan: { startedOn: START, round, doneToday: 0, review: 0, ...over } })!;
  };
  const sum = (n: number) => sizes.slice(0, n).reduce((a, b) => a + b, 0);

  const OFF = ["2026-12-26", "2026-12-27", "2026-12-30", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-09", "2027-01-10"];

  it("두 회독을 1월 13일까지 나누고, 1회독은 단원을 끊지 않고 정한 과목 순서로 간다", () => {
    expect(days[0].date).toBe(START);
    expect(days.at(-1)!.date).toBe("2027-01-13");
    expect(days.map((d) => d.round)).toEqual(days.map((d) => d.round).toSorted());
    expect([...new Set(days.flatMap((d) => d.chapters.map((c) => c.subject)))]).toEqual([4, 3, 5, 8, 1, 2, 6, 7]);
    for (const round of [1, 2]) expect(days.filter((d) => d.round === round).reduce((n, d) => n + size(d), 0)).toBe(all);
  });

  it("주말과 따로 정한 쉬는 날은 200문제 이상이고, 나머지를 평일에 고르게 나눈다", () => {
    const found = schedule(chapters.map((c) => (c.subject === 4 ? { ...c, before: c.total[0] } : c)), "2026-12-26");
    expect(found.filter((d) => d.round === 1).at(-1)!.date).toBe("2027-01-01");
    for (const d of found.filter((d) => OFF.includes(d.date))) expect(size(d)).toBeGreaterThanOrEqual(200);
    for (const round of [1, 2]) {
      const weekdays = found.filter((d) => d.round === round && !OFF.includes(d.date)).map(size);
      expect(Math.max(...weekdays)).toBeLessThan(80);
      expect(Math.max(...weekdays) - Math.min(...weekdays)).toBeLessThanOrEqual(round === 1 ? 28 : 1);
    }
  });

  it("늦게 시작해 하루 200문제로도 모자라면 모든 날에 고르게 나눈다", () => {
    const second = schedule(chapters, "2027-01-08").filter((d) => d.round === 2);
    for (const d of second) expect(Math.abs(size(d) - all / second.length)).toBeLessThanOrEqual(1);
  });

  it("다시 시작하면 이미 푼 것은 1회독의 몫에서 빠지고 밀린 것이 없다. 2회독은 전부 푼다", () => {
    const order = days.flatMap((d) => d.chapters);
    // 앞의 스무 단원은 다 풀고 그다음 단원은 셋만 풀었다
    const again = chapters.map((c) => {
      const before = order.indexOf(c) < 20 ? c.total[0] : c === order[20] ? 3 : 0;
      return { ...c, before, left: c.total[0] - before };
    });
    const solved = again.reduce((n, c) => n + c.before, 0);
    const a = agenda({ today: "2026-12-26", chapters: again, plan: { startedOn: "2026-12-26", round: 1, doneToday: 0, review: 0 } })!;
    expect(a.late).toEqual([]);
    expect(a.left).toBe(size(a.days[0]));
    expect(a.next).toMatchObject({ kind: "chapter", subject: order[20].subject, chapter: order[20].no });
    expect(a.rounds.map((r) => r.done)).toEqual([solved, 0]);
    expect(a.days.filter((d) => d.round === 1).reduce((n, d) => n + size(d), 0)).toBe(all - solved);
    expect(a.days.filter((d) => d.round === 2).reduce((n, d) => n + size(d), 0)).toBe(all);
    for (const d of a.days) expect(d.left).toBe(size(d));
  });

  it("계획 보기: 날마다 남은 수를 더하면 두 회독에서 남은 수와 같다", () => {
    for (const done of [0, sizes[0], sum(2) + 5, all + 70, all * 2]) {
      const a = at("2027-01-02", done);
      expect(a.days.reduce((n, d) => n + d.left, 0)).toBe(all * 2 - done);
      for (const d of a.days) expect(d.left).toBeLessThanOrEqual(d.to - d.from);
      expect(a.days.filter((d) => d.left && d.date < "2027-01-02").map((d) => d.date)).toEqual(a.late.map((p) => p.date));
    }
  });

  it("몫은 푼 것과 노트에 따라 바뀌지 않는다", () => {
    const later = chapters.map((c, i) => ({ ...c, left: i % 3 ? 0 : c.left, hasNote: i % 2 === 0, seen: 5 }));
    expect(schedule(later, START).map((d) => [d.date, d.from, d.to, d.chapters.map((c) => `${c.subject}-${c.no}`)])).toEqual(days.map((d) => [d.date, d.from, d.to, d.chapters.map((c) => `${c.subject}-${c.no}`)]));
  });

  it("늦게 시작해도 회독마다 하루는 있고 두 회독이 다 들어간다", () => {
    for (let late = 0; late < 25; late++) {
      const found = schedule(chapters, plus(START, late));
      expect(new Set(found.map((d) => d.round)).size).toBe(2);
      expect(found.reduce((n, d) => n + size(d), 0)).toBe(all * 2);
      expect(found).toHaveLength(Math.max(2, 17 - late));
    }
  });

  it("계획대로 17일: 날마다 그날 것만 남아 있고, 다 하면 밀린 것이 없다", () => {
    for (let i = 0; i < 17; i++) {
      const today = plus(START, i);
      const morning = at(today, sum(i));
      expect(morning).toMatchObject({ late: [], left: sizes[i] });
      expect(morning.next).not.toBeNull();
      const night = at(today, sum(i + 1));
      expect(night).toMatchObject({ late: [], left: 0, next: null });
      expect(night.more === null).toBe(i === 16);
    }
  });

  it("하루·사흘 밀리면 그대로 남아 가장 오래된 것부터 하고, 뒤의 몫은 늘지 않는다", () => {
    const one = at(plus(START, 1), 40);
    expect(one.late.map((p) => [p.date, p.left])).toEqual([[START, sizes[0] - 40]]);
    expect(one.due.map((p) => p.date)).toEqual([START, plus(START, 1)]);
    expect(one.left).toBe(sizes[0] - 40 + sizes[1]);
    expect(one.next).toMatchObject({ subject: days[0].chapters.find((c) => c.no > 3)!.subject });
    expect(lateText(one.late, plus(START, 1))).toBe(`월요일 것 ${sizes[0] - 40}문제가 밀렸어요.`);

    const three = at(plus(START, 5), sum(2));
    expect(three.late.map((p) => p.left)).toEqual(sizes.slice(2, 5));
    expect(three.due.at(-1)!.left).toBe(sizes[5]);
    expect(lateText(three.late, plus(START, 5))).toBe(`수요일 것부터 3일치 ${sizes[2] + sizes[3] + sizes[4]}문제가 밀렸어요.`);
    expect(lateText(at(plus(START, 9), sum(1)).late, plus(START, 9))).toContain("12월 29일 화요일 것부터 8일치");
  });

  it("회독이 밀려 넘어가도 앞 회독의 남은 것부터 하고, 끝나는 날이 지나도 남는다", () => {
    const crossed = at(days[R1 + 1].date, sum(R1 - 1));
    expect(crossed.due.map((p) => [p.round, p.left])).toEqual([[1, sizes[R1 - 1]], [2, sizes[R1]], [2, sizes[R1 + 1]]]);
    expect(crossed.next).toMatchObject({ kind: "note" });
    expect(at(days[R1 + 1].date, sum(R1)).next).toEqual({ kind: "mix", round: 2, count: 20 });
    expect(at("2027-01-15", sum(16)).left).toBe(sizes[16]);
  });

  it("앞당겨 한 것은 뒤의 몫이 이미 된 것으로 센다", () => {
    const ahead = at(START, sum(1) + 30);
    expect(ahead).toMatchObject({ left: 0, next: null });
    expect(ahead.more).not.toBeNull();
    expect(at(plus(START, 1), sum(1) + 30).left).toBe(sizes[1] - 30);
    expect(at(plus(START, 1), sum(2))).toMatchObject({ left: 0, late: [] });
    // 1회독을 일찍 끝내면 2회독으로 이어 갈 수 있다
    expect(at(days[R1 - 2].date, all).more).toEqual({ kind: "mix", round: 2, count: 20 });
    expect(at(days[R1 - 2].date, all).rounds.map((r) => r.done)).toEqual([all, 0]);
  });

  it("단원은 노트 → OX 퀴즈 → 문제. 문제를 풀기 시작했으면 노트와 OX는 지나간 것", () => {
    const first = days[0].chapters[0];
    const step = (over: Partial<Chapter>) =>
      agenda({ today: START, plan: { startedOn: START, round: 1, doneToday: 0, review: 0 }, chapters: chapters.map((c) => (c === first ? { ...c, ...over } : c)) })!.next;
    const place = { subject: 4, chapter: 1 };
    expect(step({})).toEqual({ kind: "note", ...place });
    expect(step({ noteDone: true })).toEqual({ kind: "quiz", ...place });
    expect(step({ noteDone: true, quizDone: true })).toEqual({ kind: "chapter", ...place });
    expect(step({ hasNote: false })).toEqual({ kind: "chapter", ...place });
    expect(step({ left: first.left - 1 })).toEqual({ kind: "chapter", ...place });
    expect(at(START, 0, { review: 3 }).next).toEqual({ kind: "review" });
    expect([timeText(3), timeText(58), timeText(134)]).toEqual(["10분쯤", "1시간쯤", "2시간 10분쯤"]);
  });
});

describe("기록", () => {
  let d1: D1Database;
  let close: () => Promise<void>;
  beforeAll(async () => ({ d1, close } = await testDb()));
  afterAll(() => close());

  const DAY = "2026-12-16";
  // 3영역 1장 4문제, 2장 2문제
  const IDS = ["24-03-01", "24-03-02", "24-03-03", "24-03-04", "24-03-05", "24-03-06"];
  beforeEach(async () => {
    const tables = ["plans", "steps", "attempts", "states", "sessions", "memos", "notes", "questions", "chapters", "subjects"];
    await d1.batch([
      ...tables.map((t) => d1.prepare(`delete from study_${t}`)),
      d1.prepare("insert into study_subjects values (3, 2, '셋째 과목')"),
      d1.prepare("insert into study_chapters values (3, 1, '첫 장'), (3, 2, '둘째 장'), (3, 3, '문제 없는 장')"),
      ...IDS.map((id, i) =>
        d1.prepare("insert into study_questions (id, subject, chapter, freq, rate, stem, choices, answer, explanation) values (?, 3, ?, ?, 50, '글', '[\"가\",\"나\",\"다\",\"라\",\"마\"]', 2, '풀이')").bind(id, i < 4 ? 1 : 2, i % 5),
      ),
    ]);
  });

  const at = (date: string) => study.overview(d1, ME, noon(date));
  const open = (step: PlanRequest, now: Date) => study.startSession(d1, ME, { from: "plan", step }, now);
  const chapter = (no: number): PlanRequest => ({ kind: "chapter", subject: 3, chapter: no });
  const answer = (s: Session, pos: number, over: Partial<Answer> = {}): Answer => ({ who: ME, id: crypto.randomUUID(), sessionId: s.id, pos, questionId: s.ids[pos], picked: 2, unsure: false, ms: 1, ...over });
  const solve = async (s: Session, now: Date, over: Partial<Answer> = {}) => {
    for (let i = 0; i < s.ids.length; i++) await study.saveAnswer(d1, ME, answer(s, i, over), now);
  };
  const one = async (id: string, now: Date, over: Partial<Answer> = {}) => solve(await study.startSession(d1, ME, { from: "ids", ids: [id] }, now), now, over);
  const state = (id: string) => d1.prepare("select round, round_on roundOn, streak from study_states where who = ? and question_id = ?").bind(ME, id).first();

  it("시작하기 전에 푼 것은 세지 않고, 두 번 눌러도 처음 날이 시작일이다", async () => {
    await one(IDS[0], noon("2026-12-15"));
    expect(await at(DAY)).toMatchObject({ today: DAY, plan: null });
    await study.startPlan(d1, ME, noon(DAY));
    await study.startPlan(d1, ME, noon("2026-12-18"));
    const found = await at(DAY);
    expect(found.plan).toEqual({ startedOn: DAY, round: 1, doneToday: 0, review: 0 });
    expect(found.chapters.map((c) => c.left)).toEqual([4, 2, 0]);
    expect((await study.overview(d1, "study", noon(DAY))).plan).toBeNull();
  });

  it("어디서 풀었든, 모르겠다고 했든 회독마다 한 번만 센다", async () => {
    await study.startPlan(d1, ME, noon(DAY));
    await one(IDS[0], noon(DAY), { picked: DONT_KNOW });
    await one(IDS[0], noon(DAY));
    await one(IDS[0], noon("2026-12-17"));
    expect(await state(IDS[0])).toMatchObject({ round: 1, roundOn: DAY });
    expect((await at(DAY)).plan!.doneToday).toBe(1);
    expect((await at("2026-12-17")).plan!.doneToday).toBe(0);
    expect((await at(DAY)).chapters.map((c) => c.left)).toEqual([3, 2, 0]);
    // 계획의 묶음은 남은 것만 낸다
    const s = await open(chapter(1), noon(DAY));
    expect(s.step).toBe("chapter");
    expect(s.ids.toSorted()).toEqual(IDS.slice(1, 4));
    expect((await study.loadSession(d1, ME, s.id)).step).toBe("chapter");
  });

  it("0시 앞뒤로 푼 것은 한국 날짜로 나뉜다", async () => {
    await study.startPlan(d1, ME, noon(DAY));
    const s = await open(chapter(1), noon(DAY));
    await study.saveAnswer(d1, ME, answer(s, 0), new Date(`${DAY}T14:59:50Z`));
    await study.saveAnswer(d1, ME, answer(s, 1), new Date(`${DAY}T15:00:10Z`));
    const before = await study.overview(d1, ME, new Date(`${DAY}T14:59:55Z`));
    const after = await study.overview(d1, ME, new Date(`${DAY}T15:00:20Z`));
    expect([before.today, after.today, after.plan!.doneToday]).toEqual([DAY, "2026-12-17", 1]);
  });

  it("두 기기에서 같은 단원을 풀어도 한 번만 세고, 새로 열면 남은 것만 나온다", async () => {
    await study.startPlan(d1, ME, noon(DAY));
    const [a, b] = [await open(chapter(1), noon(DAY)), await open(chapter(1), noon(DAY))];
    await study.saveAnswer(d1, ME, answer(a, 0), noon(DAY));
    await solve(b, noon(DAY));
    expect((await at(DAY)).plan!.doneToday).toBe(4);
    expect((await at(DAY)).chapters[0].left).toBe(0);
    await expect(open(chapter(1), noon(DAY))).rejects.toMatchObject({ status: 404 });
    // 계획의 묶음은 '풀던 문제'로 나오지 않는다
    expect((await at(DAY)).current).toBeNull();
  });

  it("앞 회독을 다 풀어야 다음 회독이 시작된다. 두 기기에서 함께 눌러도 한 번만 오른다", async () => {
    await study.startPlan(d1, ME, noon(DAY));
    await solve(await open(chapter(1), noon(DAY)), noon(DAY));
    const second = { kind: "mix", round: 2, count: 4 } as const;
    await expect(open(second, noon(DAY))).rejects.toMatchObject({ status: 404 });
    expect((await at(DAY)).plan!.round).toBe(1);
    await solve(await open(chapter(2), noon("2026-12-19")), noon("2026-12-19"));
    const [s] = await Promise.all([open(second, noon("2026-12-19")), open(second, noon("2026-12-19"))]);
    expect((await at("2026-12-19")).plan!.round).toBe(2);
    // 앞 사흘 안에 푼 것은 뒤로 간다
    expect(s.ids.toSorted()).toEqual(IDS.slice(0, 4));
    await solve(s, noon("2026-12-19"), { picked: 0 });
    expect((await at("2026-12-19")).chapters.map((c) => c.left)).toEqual([0, 2, 0]);
    await solve(await open(second, noon("2026-12-19")), noon("2026-12-19"));
  });

  it("2회독은 못 맞힌 문제부터 낸다", async () => {
    await study.startPlan(d1, ME, noon(DAY));
    await solve(await open(chapter(1), noon(DAY)), noon(DAY));
    await solve(await open(chapter(2), noon(DAY)), noon(DAY), { picked: 0 });
    // 복습할 날과 상관없이 못 맞힌 것이 앞이다
    await d1.prepare("update study_states set due = null").run();
    expect((await open({ kind: "mix", round: 2, count: 2 }, noon("2026-12-25"))).ids.toSorted()).toEqual(IDS.slice(4));
  });

  it("다시 시작한 계획에 적어 둔 수가 그 단원에 나온다. 처음 시작한 계획은 0이다", async () => {
    await study.startPlan(d1, ME, noon(DAY));
    expect((await at(DAY)).chapters.map((c) => c.before)).toEqual([0, 0, 0]);
    await d1.prepare(`update study_plans set before = '{"3-1":2}'`).run();
    expect((await at(DAY)).chapters.map((c) => c.before)).toEqual([2, 0, 0]);
  });

  it("'다시 볼 문제'는 이번 회독에 푼 것만 하루 20개까지. 안 푼 것은 몫의 맨 앞에 나온다", async () => {
    await one(IDS[3], noon("2026-12-15"), { picked: 0 });
    await study.startPlan(d1, ME, noon(DAY));
    expect((await at(DAY)).plan!.review).toBe(0);
    expect((await open(chapter(1), noon(DAY))).ids[0]).toBe(IDS[3]);
    await one(IDS[4], noon(DAY), { picked: 0 });
    expect((await at("2026-12-17")).plan!.review).toBe(1);
    const s = await open({ kind: "review" }, noon("2026-12-17"));
    expect(s.ids).toEqual([IDS[4]]);

    // 오늘 이미 20개를 봤으면 더 내지 않는다
    await d1.prepare("update study_sessions set results = ?, created_at = '2026-12-16 16:00:00.000' where id = ?").bind(JSON.stringify(Array(20).fill({})), s.id).run();
    expect((await at("2026-12-17")).plan!.review).toBe(0);
    expect((await at("2026-12-18")).plan!.review).toBe(1);
  });

  it("못 맞힌 뒤로 사이를 두고 맞힌 횟수를 센다 (마지막 주의 마라톤)", async () => {
    const t = (minutes: number) => new Date(noon(DAY).getTime() + minutes * 60_000);
    const streak = async () => (await state(IDS[0]))?.streak;
    await one(IDS[0], t(0));
    expect(await streak()).toBeNull();
    await one(IDS[0], t(10), { picked: 0 });
    expect(await streak()).toBe(0);
    await one(IDS[0], t(12));
    expect(await streak()).toBe(0);
    await one(IDS[0], t(20));
    expect(await streak()).toBe(1);
    const s = await study.startSession(d1, ME, { from: "ids", ids: [IDS[0]] }, t(30));
    const a = answer(s, 0);
    await study.saveAnswer(d1, ME, a, t(30));
    expect(await streak()).toBe(2);
    await study.saveAnswer(d1, ME, { ...a, unsure: true }, t(30));
    expect(await streak()).toBe(0);
    await study.saveAnswer(d1, ME, { ...a, unsure: false }, t(30));
    expect(await streak()).toBe(2);
  });

  it("노트와 OX를 끝낸 것이 남고, 계획은 한 문제도 세기 전에만 취소된다", async () => {
    await study.startPlan(d1, ME, noon(DAY));
    await study.finishStep(d1, ME, { subject: 3, chapter: 1, kind: "note" }, noon(DAY));
    expect((await at(DAY)).chapters[0]).toMatchObject({ noteDone: true, quizDone: false });
    await study.finishStep(d1, ME, { subject: 3, chapter: 1, kind: "quiz" }, noon(DAY));
    expect((await at(DAY)).chapters[0]).toMatchObject({ noteDone: true, quizDone: true });
    await study.cancelPlan(d1, ME);
    expect(await at(DAY)).toMatchObject({ plan: null, chapters: [{ noteDone: false }, {}, {}] });
    await study.startPlan(d1, ME, noon(DAY));
    await one(IDS[0], noon(DAY));
    await expect(study.cancelPlan(d1, ME)).rejects.toMatchObject({ status: 409 });
  });
});

// 0005: 지금 실제 DB(0004까지)에 책과 계획을 함께 올릴 때
it.each(["0005", "0006"])("%s부터 적용해도 이미 푼 기록을 지우거나 바꾸지 않는다", async (from) => {
  const { env, dispose } = await getPlatformProxy<Env>({ remoteBindings: false, persist: false });
  const d1 = holdStatements(env.DB);
  const files = readdirSync("migrations").filter((f) => f.endsWith(".sql")).sort();
  const apply = async (list: string[]) => {
    for (const f of list) await d1.batch(readFileSync(`migrations/${f}`, "utf8").split("--> statement-breakpoint").map((s) => d1.prepare(s)));
  };
  await apply(files.filter((f) => f < from));
  await d1.batch([
    d1.prepare("insert into study_sessions (id, who, ids, orders, results) values ('s1', 'owner', '[\"a\",\"b\"]', '[\"01234\",\"43210\"]', '[{\"id\":\"a\",\"ok\":true,\"unsure\":false}]')"),
    d1.prepare("insert into study_attempts (id, who, question_id, picked, ok, unsure, ms, stage_before, due_before) values ('t1', 'owner', 'a', 2, 1, 0, 900, 1, '2026-12-13')"),
    d1.prepare("insert into study_states (who, question_id, tries, last_ok, stage, due, answer_at, favorite_at) values ('owner', 'a', 3, 1, 2, '2026-12-20', 4, '2026-12-12 01:00:00'), ('owner', 'b', 0, null, null, null, null, '2026-12-12 01:00:00')"),
    d1.prepare("insert into study_memos (who, subject, chapter, line, text) values ('owner', 3, 1, 'l1', '주석')"),
  ]);
  const tables = ["sessions", "attempts", "states", "memos"];
  const dump = async () => (await d1.batch(tables.map((t) => d1.prepare(`select * from study_${t} order by 1, 2`)))).map((r) => r.results as Record<string, unknown>[]);
  const before = await dump();
  await apply(files.filter((f) => f >= from));
  const after = await dump();
  before.forEach((rows, t) => {
    expect(after[t]).toHaveLength(rows.length);
    rows.forEach((row, i) => {
      expect(after[t][i]).toMatchObject(row);
      // 더한 칸은 모두 비어 있다
      for (const [k, v] of Object.entries(after[t][i])) if (!(k in row)) expect(v).toBeNull();
    });
  });
  await dispose();
});
