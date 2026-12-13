import type { D1Database } from "@cloudflare/workers-types";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DONT_KNOW, type Answer, type Picks, type Session } from "@/modules/study/types";
import { finishMock, loadMock, marathonAgain, savePicks, startMock } from "@/worker/study/lastWeek";
import { clock, gradeMock, nextMock } from "@/modules/study/lastWeek";
import { guess, next } from "@/modules/study/nav";
import * as study from "@/worker/study/service";
import { testDb } from "./d1";

/** 마지막 주 — 모의고사와 어려운 문제 마라톤. 문제는 모두 지어낸 것이다 */

const ME = "owner";
const T0 = new Date("2027-01-10T03:00:00Z");
const t = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

let d1: D1Database;
let close: () => Promise<void>;
beforeAll(async () => ({ d1, close } = await testDb()));
afterAll(() => close());

const two = (n: number) => String(n).padStart(2, "0");
const put = (ids: { id: string; subject: number; freq?: number }[]) =>
  d1
    .prepare(
      `insert into study_questions (id, subject, chapter, freq, rate, stem, choices, answer, explanation)
       select value ->> 'id', value ->> 'subject', 1, coalesce(value ->> 'freq', 1), 50, '글', '["가","나","다","라","마"]', 2, '풀이' from json_each(?)`,
    )
    .bind(JSON.stringify(ids));

beforeEach(async () => {
  const tables = ["mocks", "plans", "attempts", "states", "sessions", "questions", "chapters", "subjects"];
  await d1.batch([...tables.map((x) => d1.prepare(`delete from study_${x}`)), d1.prepare("insert into study_subjects values (1, 1, '첫째'), (2, 1, '둘째'), (3, 2, '셋째')")]);
});

const all = async (sql: string) => (await d1.prepare(sql).all()).results;

describe("마지막 주의 계산", () => {
  const subjects = [1, 2, 3].map((period) => ({ id: period, period, title: "" }));
  const seen = (...keys: string[]) => ({ subjects, mocks: keys.map((k) => ({ no: Number(k[0]), period: Number(k[1]), size: 50, finished: !k[2], correct: 1 })) });

  it("모의고사는 밀린 교시부터 차례로. 시작만 한 것은 아직 남은 것이다", () => {
    expect(nextMock(seen())).toEqual({ no: 1, period: 1, date: "2027-01-10" });
    expect(nextMock(seen("11", "12?"))).toEqual({ no: 1, period: 2, date: "2027-01-10" });
    expect(nextMock(seen("11", "12", "13"))).toEqual({ no: 2, period: 1, date: "2027-01-12" });
    expect(nextMock(seen("11", "12", "13", "21", "22", "23", "31", "32", "33"))).toBeNull();
  });

  it("점수, 과락, 많이 틀린 단원, 넘긴 시간을 낸다. 채점하지 않은 교시는 넣지 않는다", () => {
    const part = (period: number, right: number, size: number, minutes: number | null) => ({
      period,
      ids: Array.from({ length: size }, (_, i) => `24-0${period}-${two(i + 1)}`),
      orders: Array.from({ length: size }, () => [0, 1, 2, 3, 4]),
      picks: Object.fromEntries(Array.from({ length: size - 1 }, (_, i) => [i, i < right ? 2 : 0])),
      startedAt: t(0).toISOString(),
      finishedAt: minutes === null ? null : t(minutes).toISOString(),
      marks: minutes === null ? null : Array.from({ length: size }, (_, i) => ({ subject: period, chapter: 1 + (i % 2), answer: 2 })),
    });
    const g = gradeMock({ now: "", parts: [part(1, 8, 10, 9), part(2, 3, 10, 25), part(3, 10, 10, null)] });
    expect(g.periods).toEqual([
      { period: 1, right: 8, size: 10, failed: false, over: 0 },
      { period: 2, right: 3, size: 10, failed: true, over: 15 },
    ]);
    expect([g.right, g.size, g.wrong.length]).toEqual([11, 20, 9]);
    expect(g.wrong.at(-1)).toMatchObject({ id: "24-02-10", picked: DONT_KNOW });
    expect(g.weak.map((w) => [w.subject, w.chapter, w.wrong])).toEqual([[2, 2, 4], [2, 1, 3], [1, 1, 1]]);
    expect([clock(725_000), clock(59_100), clock(-1)]).toEqual(["12:05", "1:00", "0:00"]);
  });

  it("교시를 끝내면 결과가 그 자리를 잇고, 틀린 문제에서는 결과로 돌아간다", () => {
    expect(next(["home", "mock-1-2"], "mock-1")).toEqual(["home", "mock-1"]);
    expect(next(["home", "mock-1"], "mock-1-3")).toEqual(["home", "mock-1-3"]);
    expect(next(["home", "mock-1"], "wrong-1")).toEqual(["home", "mock-1", "wrong-1"]);
    expect(guess("wrong-2")).toEqual(["home", "mock-2", "wrong-2"]);
    expect([guess("mock-1-2"), guess("marathon"), guess("mock-4")]).toEqual([["home", "mock-1-2"], ["home", "marathon"], ["home"]]);
  });
});

describe("모의고사", () => {
  const key = { no: 1, period: 1 };
  // 과목마다 25자리에 세 회차. 첫째 과목의 25번 자리는 두 회차뿐이고 1번 자리에는 옛 회차가 하나 더 있다
  beforeEach(() => {
    const ids = [1, 2, 3].flatMap((subject) => [24, 23, 22].flatMap((r) => Array.from({ length: 25 }, (_, i) => ({ id: `${r}-${two(subject)}-${two(i + 1)}`, subject }))));
    return put([...ids.filter((q) => q.id !== "22-01-25"), { id: "20-01-01", subject: 1 }]).run();
  });

  it("교시마다 과목당 25문제를 번호 순서로, 최신 회차부터 낸다. 세 벌은 겹치지 않고 모자란 자리는 같은 과목에서 채운다", async () => {
    const sets = [];
    for (const no of [1, 2, 3]) sets.push((await startMock(d1, ME, { no, period: 1 }, T0)).parts[0]);
    expect(sets.map((s) => s.ids.length)).toEqual([50, 50, 50]);
    expect(sets[0].ids).toEqual([1, 2].flatMap((s) => Array.from({ length: 25 }, (_, i) => `24-${two(s)}-${two(i + 1)}`)));
    expect(new Set(sets[1].ids.map((id) => id.slice(0, 2)))).toEqual(new Set(["23"]));
    expect(sets[2].ids).toContain("20-01-01");
    expect(sets[2].ids.filter((id) => id.slice(3, 5) === "01")).toHaveLength(25);
    expect(new Set(sets.flatMap((s) => s.ids)).size).toBe(150);
    for (const o of sets[0].orders) expect(o.toSorted()).toEqual([0, 1, 2, 3, 4]);
    expect((await startMock(d1, ME, { no: 1, period: 2 }, T0)).parts.map((p) => p.ids.length)).toEqual([50, 25]);
    await expect(startMock(d1, ME, { no: 1, period: 3 }, T0)).rejects.toMatchObject({ status: 404 });
  });

  it("두 번 눌러도 처음 것 그대로이고 시계도 처음부터 간다. 채점 전에는 정답을 주지 않는다", async () => {
    const [a, b] = await Promise.all([startMock(d1, ME, key, T0), startMock(d1, ME, key, t(1))]);
    expect(b.parts).toEqual(a.parts);
    const later = await startMock(d1, ME, key, t(5));
    expect(later).toEqual({ now: t(5).toISOString(), parts: a.parts });
    expect(later.parts[0]).toMatchObject({ picks: {}, finishedAt: null, marks: null });
    expect((await loadMock(d1, "study", 1)).parts).toEqual([]);
  });

  it("두 기기에서 고른 답이 합쳐지고, 바꾸거나 지울 수 있다", async () => {
    await startMock(d1, ME, key, T0);
    await savePicks(d1, ME, { ...key, picks: { "0": 1, "1": 2 } });
    await savePicks(d1, ME, { ...key, picks: { "49": 0, "0": 3 } });
    await savePicks(d1, ME, { ...key, picks: { "1": null } });
    expect((await loadMock(d1, ME, 1)).parts[0].picks).toEqual({ "0": 3, "49": 0 });
  });

  it("채점하면 푼 기록과 복습, 회독에 남는다. 다시 보내도 한 번만이고 그 뒤에는 답을 바꿀 수 없다", async () => {
    await d1.prepare("insert into study_plans (who, started_on, round) values (?, '2026-12-16', 3)").bind(ME).run();
    const [first, second] = (await startMock(d1, ME, key, T0)).parts[0].ids;
    // 다른 문제의 기록은 건드리지 않는다
    await d1.prepare("insert into study_states (who, question_id, tries, last_ok, streak, answered_at, round) values (?, ?, 4, 0, 1, '2027-01-08T00:00:00.000Z', 3), (?, '22-03-01', 7, 1, null, null, 2)").bind(ME, first, ME).run();
    const picks: Picks = { "0": 2, "1": 0, "2": 2 };
    const [done] = await Promise.all([finishMock(d1, ME, { ...key, picks }, t(50)), finishMock(d1, ME, { ...key, picks }, t(50))]);
    expect(done.parts[0]).toMatchObject({ picks, finishedAt: t(50).toISOString() });
    expect(done.parts[0].marks).toHaveLength(50);
    expect(done.parts[0].marks![0]).toEqual({ subject: 1, chapter: 1, answer: 2 });
    await finishMock(d1, ME, { ...key, picks: { "1": 2 } }, t(60));
    expect(await all("select picked, ok, count(*) n from study_attempts group by picked, ok order by picked")).toEqual([
      { picked: DONT_KNOW, ok: 0, n: 47 },
      { picked: 0, ok: 0, n: 1 },
      { picked: 2, ok: 1, n: 2 },
    ]);
    expect(await all(`select tries, last_ok, streak, round, round_on from study_states where question_id = '${first}'`)).toEqual([{ tries: 5, last_ok: 1, streak: 2, round: 3, round_on: null }]);
    expect(await all(`select tries, last_ok, stage, due, streak, round, round_on from study_states where question_id = '${second}'`)).toEqual([{ tries: 1, last_ok: 0, stage: 0, due: "2027-01-11", streak: 0, round: 3, round_on: "2027-01-10" }]);
    expect(await all("select tries, last_ok, streak, round from study_states where question_id = '22-03-01'")).toEqual([{ tries: 7, last_ok: 1, streak: null, round: 2 }]);
    await expect(savePicks(d1, ME, { ...key, picks: { "1": 2 } })).rejects.toMatchObject({ status: 409 });
    expect((await study.overview(d1, ME, t(60))).mocks).toEqual([{ no: 1, period: 1, size: 50, finished: true, correct: 2 }]);
    expect((await study.overview(d1, "study", t(60))).mocks).toEqual([]);
  });
});

describe("어려운 문제 마라톤", () => {
  let n = 0;
  const run = (now: Date) => study.startSession(d1, ME, { from: "marathon" }, now);
  const solve = async (s: Session, now: Date, wrong: string[] = []) => {
    for (const [pos, id] of s.ids.entries()) {
      const a: Answer = { who: ME, id: crypto.randomUUID(), sessionId: s.id, pos, questionId: id, picked: wrong.includes(id) ? 0 : 2, unsure: false, ms: 1 };
      await study.saveAnswer(d1, ME, a, new Date(now.getTime() + pos * 1000));
    }
  };
  const hard = async () => (await study.overview(d1, ME, T0)).hard;
  /** streak마다 몇 문제씩 푼 것으로 해 둔다. 뒤의 것일수록 최근에 풀었다 */
  const seed = async (...streaks: (number | null)[]) => {
    n = 0;
    const rows = streaks.map((streak) => ({ id: `24-01-${two(n++)}`, subject: 1, freq: n % 5, streak, at: new Date(T0.getTime() - 86_400_000 + n * 60_000).toISOString() }));
    const big = rows.map((r, i) => ({ ...r, id: `${two(10 + Math.floor(i / 90))}-01-${two(i % 90)}` }));
    await d1.batch([put(big), d1.prepare("insert into study_states (who, question_id, tries, last_ok, streak, answered_at) select ?, value ->> 'id', 1, 1, value ->> 'streak', value ->> 'at' from json_each(?)").bind(ME, JSON.stringify(big))]);
    return big;
  };

  it("어려운 적이 없으면 낼 것이 없고, 틀린 문제가 생기면 판이 만들어진다", async () => {
    await seed(null, null, 2);
    expect(await hard()).toEqual({ all: 1, done: 1, board: 0, cells: [] });
    await expect(run(T0)).rejects.toMatchObject({ status: 404 });
    await d1.prepare("update study_states set streak = 0 where question_id = '10-01-00'").run();
    const s = await run(T0);
    expect(s.step).toBe("marathon");
    expect(s.ids).toHaveLength(3);
    expect(await hard()).toMatchObject({ all: 2, done: 1, board: 1 });
    expect((await study.overview(d1, ME, T0)).current).toBeNull();
  });

  it("백 칸씩, 못 끝낸 것과 자주 나온 유형부터 담고 하던 판은 바뀌지 않는다", async () => {
    const rows = await seed(...Array(130).fill(0), ...Array(20).fill(2));
    await Promise.all([run(T0), run(T0)]);
    const board = async () => (await all("select question_id id from study_states where board = 1 order by 1")).map((r) => r.id);
    const first = await board();
    expect(first).toHaveLength(100);
    const left = rows.slice(0, 130).filter((r) => !first.includes(r.id));
    expect(Math.max(...left.map((r) => r.freq))).toBeLessThanOrEqual(Math.min(...rows.filter((r) => first.includes(r.id)).map((r) => r.freq)));
    await d1.prepare("update study_states set streak = 0 where question_id = ?").bind(rows[149].id).run();
    await run(t(1));
    expect(await board()).toEqual(first);

    // 판을 다 칠하면 남은 31개와, 자리가 비어 완료한 것도 들어온다
    await d1.prepare("update study_states set streak = 2 where board = 1").run();
    await run(t(2));
    const now = await hard();
    expect(now).toMatchObject({ board: 2, all: 150, done: 119 });
    expect(now.cells.filter((c) => c === 0)).toHaveLength(31);
    expect(now.cells).toHaveLength(50);
  });

  it("오래전에 푼 것부터 열 개씩. 틀린 문제는 맨 뒤로 가고 두 번 맞히면 완료다", async () => {
    const ids = (await seed(...Array(14).fill(0))).map((r) => r.id);
    const a = await run(T0);
    expect(a.ids).toEqual(ids.slice(0, 10));
    await solve(a, T0, [ids[0], ids[5]]);
    const b = await run(t(1));
    expect(b.ids).toEqual([...ids.slice(10), ...ids.slice(0, 6)]);
    await solve(b, t(10));
    expect((await hard()).cells.toSorted()).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2]);
  });

  it("몇 개 안 남으면 완료한 칸과 다른 문제를 섞어 열 개를 채운다", async () => {
    const ids = (await seed(2, 2, 2, 1, null, null, null, null, null, null, null, null)).map((r) => r.id);
    const s = await run(T0);
    expect(s.ids).toHaveLength(10);
    expect(s.ids).toEqual(ids.slice(0, 10));
    // 섞인 문제를 틀리면 그 칸도 다시 '아직'
    await solve(s, T0, [ids[1]]);
    expect((await hard()).cells.toSorted()).toEqual([0, 2, 2, 2]);
  });

  it("다 끝내면 멈추고, '한 바퀴 더'는 모든 칸을 한 번 맞힘으로 되돌린다", async () => {
    await seed(2, 1, null);
    await expect(marathonAgain(d1, ME)).rejects.toMatchObject({ status: 409 });
    await solve(await run(T0), T0);
    expect(await hard()).toMatchObject({ all: 2, done: 2, cells: [2, 2] });
    await expect(run(t(5))).rejects.toMatchObject({ status: 404 });
    await marathonAgain(d1, ME);
    expect(await hard()).toEqual({ all: 2, done: 0, board: 0, cells: [] });
    await run(t(6));
    expect(await hard()).toEqual({ all: 2, done: 0, board: 1, cells: [1, 1] });
  });
});
