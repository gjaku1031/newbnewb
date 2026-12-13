import type { D1Database } from "@cloudflare/workers-types";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LINE_ID, pieces } from "@/modules/study/lastday";
import { guess, next } from "@/modules/study/nav";
import { loadLastDay, setLearned } from "@/worker/study/lastday";
import { testDb } from "./d1";

/** 시험 전날 '이것만 봐'. 문제는 모두 지어낸 것이다 */

let d1: D1Database;
let close: () => Promise<void>;
beforeAll(async () => ({ d1, close } = await testDb()));
afterAll(() => close());

const ME = "owner";
const EVE = new Date("2027-01-15T03:00:00Z");
let n = 0;
const tried = (id: string, at: string, ok: 0 | 1, unsure: 0 | 1 = 0, who = ME) =>
  d1.prepare("insert into study_attempts (id, who, question_id, picked, ok, unsure, ms, created_at) values (?, ?, ?, 0, ?, ?, 1, ?)").bind(`a${n++}`, who, id, ok, unsure, at);

beforeEach(async () => {
  await d1.batch([
    ...["attempts", "learned", "sheets", "questions"].map((t) => d1.prepare(`delete from study_${t}`)),
    ...Array.from({ length: 60 }, (_, i) =>
      d1
        .prepare("insert into study_questions (id, subject, chapter, freq, rate, stem, choices, answer, explanation, detail) values (?, 1, 1, ?, 50, '글', '[\"가\",\"나\",\"다\",\"라\",\"마\"]', 2, '풀이', ?)")
        .bind(`24-01-${String(i + 1).padStart(2, "0")}`, i % 5, i ? null : JSON.stringify({ tip: "요령" })),
    ),
  ]);
});

describe("끝까지 틀린 것", () => {
  it("마지막에 틀리거나 헷갈린 문제만, 많이 틀린 것부터 낸다", async () => {
    await d1.batch([
      tried("24-01-01", "2026-12-20 01:00:00", 0),
      tried("24-01-01", "2027-01-10 01:00:00", 0),
      tried("24-01-02", "2026-12-20 01:00:00", 0),
      tried("24-01-02", "2027-01-10 01:00:00", 1),
      tried("24-01-03", "2027-01-10 01:00:00", 1, 1),
      tried("24-01-04", "2027-01-10 01:00:00", 0, 0, "study"),
    ]);
    const { missed } = await loadLastDay(d1, ME, EVE);
    expect(missed.map((q) => q.id)).toEqual(["24-01-01", "24-01-03"]);
    expect(missed[0]).toEqual({ id: "24-01-01", subject: 1, stem: "글", box: null, answer: "다", tip: "요령" });
  });

  it("1월 14일 밤까지의 기록으로 정해, 전날에 풀어도 목록이 바뀌지 않는다. 40개까지", async () => {
    await d1.batch([tried("24-01-01", "2027-01-14 14:59:00", 0), tried("24-01-01", "2027-01-15 01:00:00", 1), tried("24-01-02", "2027-01-15 01:00:00", 0)]);
    expect((await loadLastDay(d1, ME, EVE)).missed.map((q) => q.id)).toEqual(["24-01-01"]);
    await d1.batch(Array.from({ length: 50 }, (_, i) => tried(`24-01-${String(i + 1).padStart(2, "0")}`, "2027-01-14 02:00:00", 0)));
    expect((await loadLastDay(d1, ME, EVE)).missed).toHaveLength(40);
  });
});

it("외운 줄을 적고 되돌린다. 자료가 없어도 열린다", async () => {
  expect(await loadLastDay(d1, ME, EVE)).toEqual({ at: EVE.toISOString(), sheet: null, missed: [], learned: [] });
  const sheet = { subjects: [{ subject: 1, lines: [{ id: "s1-1", chapter: 1, text: "사과는 ==빨강==이다." }] }], tables: [] };
  await d1.prepare("insert into study_sheets (id, body) values ('lastday', ?)").bind(JSON.stringify(sheet)).run();
  await setLearned(d1, ME, "s1-1", true);
  await setLearned(d1, ME, "s1-1", true);
  expect(await loadLastDay(d1, ME, EVE)).toMatchObject({ sheet, learned: ["s1-1"] });
  expect((await loadLastDay(d1, "study", EVE)).learned).toEqual([]);
  await setLearned(d1, ME, "s1-1", false);
  expect((await loadLastDay(d1, ME, EVE)).learned).toEqual([]);
});

it("가릴 낱말을 나누고, 줄 id와 주소를 알아본다", () => {
  expect(pieces("==빨강==은 사과, 노랑은 ==배==다")).toEqual([
    { text: "빨강", hidden: true },
    { text: "은 사과, 노랑은 ", hidden: false },
    { text: "배", hidden: true },
    { text: "다", hidden: false },
  ]);
  expect(["s3-12", "t10-4", "q-24-01-01"].every((id) => LINE_ID.test(id))).toBe(true);
  expect(["s9-1", "q-1", "t1", ""].some((id) => LINE_ID.test(id))).toBe(false);
  expect(guess("last")).toEqual(["home", "last"]);
  expect(next(["home"], "last")).toEqual(["home", "last"]);
});
