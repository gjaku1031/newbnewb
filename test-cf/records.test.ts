import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { D1Database } from "@cloudflare/workers-types";
import type { Caution, MissingItem, QuestionRecord } from "@/lib/types";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import type { Db } from "@/worker/db/client";
import * as s from "@/worker/db/schema";
import * as cautions from "@/worker/services/cautions";
import * as itemsService from "@/worker/services/items";
import * as records from "@/worker/services/records";
import { saveSettings } from "@/worker/services/settings";
import { loadWorkspace } from "@/worker/services/workspace";
import { rescheduleProposal } from "../test/fixtures/mocks/reschedule";
import { testDb } from "./d1";
import { clear, seedDemo } from "./seed";

/** 단순 저장(주의할 점·질문·재배치·설정) — 저장한 값과, 동시에 눌렀을 때 */

let db: Db;
let d1: D1Database;
let close: () => Promise<void>;
beforeAll(async () => ({ db, d1, close } = await testDb()));
afterAll(() => close());
beforeEach(async () => {
  await clear(db);
  await seedDemo(db);
});

const load = async () => JSON.parse(await loadWorkspace(d1, false)) as WorkspaceSnapshot;
const together = <T>(n: number, fn: (i: number) => Promise<T>) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));

describe("주의할 점", () => {
  const c: Caution = {
    id: "cx", point: "보고서 첫 줄은 결론", wrong: "시간순으로 썼음", by: "팀장님", source: { kind: "memo", id: "m1" },
    wikiRefs: ["weekly-report", "corporate-card"], tags: ["report"], createdAt: "2026-12-12", review: { nextReview: "2026-12-13", intervalDays: 1 },
  };
  const saved = async () => (await load()).cautions.find((x) => x.id === c.id);

  it("추가·수정(위키·태그 갈아끼우기, 없는 것은 건너뜀)·삭제", async () => {
    await cautions.saveCaution(db, c);
    expect(await saved()).toEqual(c);
    await cautions.saveCaution(db, { ...c, point: "결론 먼저", wrong: undefined, createdAt: "2020-01-01", source: { kind: "manual" }, wikiRefs: ["no-such", "weekly-report", "weekly-report"], tags: ["no-tag"] });
    // 만든 날과 어디서 나왔는지는 고쳐도 그대로
    const { wrong: _wrong, ...rest } = c;
    expect(_wrong).toBeDefined();
    expect(await saved()).toEqual({ ...rest, point: "결론 먼저", wikiRefs: ["weekly-report"], tags: [] });
    await cautions.deleteCaution(db, c.id);
    expect(await saved()).toBeUndefined();
  });

  it("다시 봤어요 → 간격 2배(최대 60일), 익혔어요 → 보관", async () => {
    await cautions.saveCaution(db, { ...c, review: { nextReview: "2026-12-13", intervalDays: 40 } });
    const review = await cautions.reviewCaution(db, c.id);
    expect(review?.intervalDays).toBe(60);
    expect((await saved())?.review).toEqual(review);
    expect(await cautions.reviewCaution(db, "없음")).toBeNull();
    await cautions.setCautionArchived(db, c.id, true);
    expect((await saved())?.archived).toBe(true);
    await cautions.setCautionArchived(db, c.id, false);
    expect((await saved())?.archived).toBeUndefined();
  });
});

describe("질문", () => {
  const missing = (n: number): MissingItem[] => Array.from({ length: n }, (_, i) => ({ kind: "ask_person", what: `물을 것 ${i}`, target: "팀장님" }));
  const add = (id: string, list: MissingItem[]) =>
    db.insert(s.questions).values({ id, askedAt: "2026-12-12 09:00:00", question: "?", verdict: "NEED_INFO", confidence: 0.5, rationale: "", citations: [], missing: list, status: "open", modelId: "m" });
  const saved = async (id: string) => (await load()).questions.find((q) => q.id === id) as QuestionRecord;

  it("여러 기기가 동시에 다른 칸의 답을 적어도 모두 남고, 다 채우면 해결된다", async () => {
    await add("qx", missing(8));
    await together(7, (i) => records.answerMissing(db, "qx", i, `답 "${i}"`));
    expect((await saved("qx")).status).toBe("open");
    await records.answerMissing(db, "qx", 7, '답 "7"');
    const q = await saved("qx");
    expect(q.status).toBe("resolved");
    expect(q.missing).toEqual(missing(8).map((m, i) => ({ ...m, done: true, answer: `답 "${i}"` })));
  });

  it("없는 칸·없는 질문은 아무것도 바꾸지 않는다", async () => {
    await add("qy", missing(1));
    await records.answerMissing(db, "qy", 1, "답");
    await records.answerMissing(db, "없음", 0, "답");
    expect(await saved("qy")).toMatchObject({ status: "open", missing: missing(1) });
  });

  it("피드백을 남기고 지운다", async () => {
    await add("qz", []);
    await records.setQuestionFeedback(db, "qz", "down");
    expect((await saved("qz")).feedback).toBe("down");
    await records.setQuestionFeedback(db, "qz", null);
    expect((await saved("qz")).feedback).toBeUndefined();
  });
});

describe("재배치", () => {
  const p = rescheduleProposal;
  const ids = p.items.map((c) => c.itemId);
  const itemOf = async (id: string) => (await load()).items.find((i) => i.id === id)!;

  it("수락한 것만 반영하고, 기간 길이와 나머지 내용은 그대로다", async () => {
    const before = await load();
    const [first, ...rest] = p.items;
    expect(await records.applyReschedule(db, p.id, [first.itemId, "no-such-item"])).toBe(1);
    const after = await load();
    // 10/31~11/3 → 이틀 밀려 11/2~11/5
    const was = before.items.find((i) => i.id === first.itemId)!;
    expect(after.items.find((i) => i.id === first.itemId)).toEqual({
      ...was, start: was.start && `${first.toDate}${was.start.slice(10)}`, end: was.end && `2026-11-05${was.end.slice(10)}`, priority: first.toPriority,
    });
    for (const r of rest) expect(after.items.find((i) => i.id === r.itemId)).toEqual(before.items.find((i) => i.id === r.itemId));
    expect(after.reschedule?.appliedAt).toBeTruthy();
    expect(after.reschedule?.items.map((i) => i.accepted)).toEqual([true, false, false, false]);
  });

  it("날짜가 없던 할 일은 그날 하루로 놓는다", async () => {
    const free = p.items.find((c) => !c.fromDate)!;
    expect((await itemOf(free.itemId)).start).toBeUndefined();
    await records.applyReschedule(db, p.id, [free.itemId]);
    expect(await itemOf(free.itemId)).toMatchObject({ start: `${free.toDate}T00:00`, end: `${free.toDate}T23:59`, allDay: true });
  });

  it("동시에 여러 번 눌러도 한 번만 밀린다", async () => {
    const counts = await together(8, () => records.applyReschedule(db, p.id, ids));
    expect(counts.filter((n) => n > 0)).toEqual([ids.length]);
    expect(await records.applyReschedule(db, p.id, ids)).toBe(0);
    for (const c of p.items) expect((await itemOf(c.itemId)).start?.slice(0, 10)).toBe(c.toDate);
  });

  it("반영하는 사이 항목의 날짜를 고쳐도, 고친 날짜를 옛 날짜로 되돌리지 않는다", async () => {
    const change = p.items[0]; // 10/31 → 11/2 (이틀)
    const was = await itemOf(change.itemId);
    const edited = { ...was, title: "그 사이 고친 제목", start: "2026-12-10T00:00", end: "2026-12-11T23:59" };
    for (let round = 0; round < 10; round++) {
      await itemsService.saveItem(db, was);
      await db.update(s.rescheduleProposals).set({ appliedAt: null, items: p.items }).where(eq(s.rescheduleProposals.id, p.id));
      const [count] = await Promise.all([records.applyReschedule(db, p.id, [change.itemId]), itemsService.saveItem(db, edited)]);
      expect(count).toBe(1);
      const now = await itemOf(change.itemId);
      expect(now.title).toBe(edited.title);
      // 나중에 저장한 값 그대로이거나, 고친 날짜에서 이틀 밀린 값
      expect([`${edited.start} ${edited.end}`, "2026-12-12T00:00 2026-12-13T23:59"]).toContain(`${now.start} ${now.end}`);
    }
  });
});

it("설정은 한 줄로 저장되고 요일은 겹치지 않게 정리된다", async () => {
  await saveSettings(db, { morningTime: "07:30", days: [6, 0, 6] });
  await saveSettings(db, { morningTime: "09:00", days: [5, 1, 5] });
  expect((await load()).settings).toEqual({ morningTime: "09:00", days: [1, 5] });
});
