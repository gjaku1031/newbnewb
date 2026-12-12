import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { D1Database } from "@cloudflare/workers-types";
import { toPlan } from "@/runner/kinds/newb-memo";
import type { Db } from "@/worker/db/client";
import { guard } from "@/worker/db/guard";
import * as s from "@/worker/db/schema";
import { KINDS } from "@/worker/jobs/kinds";
import { claimJob, enqueue, jobStatus, reportJob } from "@/worker/jobs/queue";
import { jobRunner, jobs } from "@/worker/jobs/schema";
import { BadResult, type WorkerKind } from "@/worker/jobs/types";
import * as memos from "@/worker/services/memos";
import { applyRevision } from "@/worker/services/wiki";
import { testDb } from "./d1";
import { MEMO_ANSWER } from "./fake";
import { clear, seedDemo } from "./seed";

/** 작업 대기열: 하나씩만 나가고, 한 번만 저장되고, 부탁한 것이 사라지지 않는지 */

let db: Db;
let d1: D1Database;
let close: () => Promise<void>;
/** 시험용 종류: 결과를 태그 이름으로 저장한다. 여러 번 돌 수 있다 */
const note: WorkerKind = {
  maxResult: 1000,
  apply: (db, job, result) => {
    if (typeof result !== "string") throw new BadResult("글자가 아님");
    return [db.insert(s.tags).values({ id: `${job.ref}-${result}`, label: result, color: "#000" })];
  },
  fail: (db, job, error) => [db.insert(s.tags).values({ id: `${job.ref}-failed`, label: error, color: "#000" })],
};
beforeAll(async () => {
  KINDS["test.note"] = () => note;
  ({ db, d1, close } = await testDb());
});
afterAll(async () => {
  delete KINDS["test.note"];
  await close();
});
beforeEach(async () => {
  await clear(db);
  await db.batch([db.delete(jobs), db.delete(jobRunner)]);
});

const BOTH = { "test.note": 60, "newb.memo": 60 };
type Claimed = { id: string; kind: string; claim: string; input: unknown };
const claim = async (kinds: Record<string, number> = BOTH, more: { state?: "ok" | "login" | "limit"; loginExpiresAt?: string | null } = {}) => {
  const text = await claimJob(db, { kinds, state: "ok", loginExpiresAt: null, ...more });
  return text ? (JSON.parse(text) as Claimed) : null;
};
const ask = (ref: string, input: unknown = null, priority?: 0 | 1) => enqueue(db, { kind: "test.note", ref, input, priority });
const done = (j: Claimed, result: unknown) => reportJob(db, j.id, { claim: j.claim, result }, 10);
const fails = (j: Claimed, error: "crash" | "refused" = "crash") => reportJob(db, j.id, { claim: j.claim, error }, 10);
const row = async (ref: string) => (await db.select().from(jobs).where(eq(jobs.ref, ref)).orderBy(sql`rowid desc`))[0];
const labels = async () => (await db.select({ id: s.tags.id }).from(s.tags)).map((t) => t.id).sort();
/** 점유 시간이나 다시 할 시각이 지난 것으로 */
const pass = () => d1.batch([d1.prepare("update jobs set lease_until = '2020-01-01' where lease_until is not null"), d1.prepare("update jobs set run_after = '2020-01-01'")]);

describe("가져가기", () => {
  it("동시에 여럿이 물어도 작업 하나는 한 곳에만 나간다", async () => {
    for (let round = 0; round < 10; round++) {
      await ask(`r${round}`);
      const got = (await Promise.all(Array.from({ length: 8 }, () => claim()))).filter(Boolean);
      expect(got).toHaveLength(1);
      await done(got[0]!, "ok");
    }
    expect(await labels()).toHaveLength(10);
  });

  it("사람이 기다리는 것을 먼저, 그 안에서는 먼저 부탁한 것부터", async () => {
    await ask("batch", null, 1);
    await ask("first");
    await ask("second");
    expect([(await claim())!, (await claim())!, (await claim())!].map((j) => j.id)).toEqual([(await row("first")).id, (await row("second")).id, (await row("batch")).id]);
    expect(await claim()).toBeNull();
  });

  it("할 수 있다고 한 종류만 준다", async () => {
    await ask("a");
    expect(await claim({ "newb.memo": 60 })).toBeNull();
    expect(await claim({})).toBeNull();
    expect(await claim()).toMatchObject({ kind: "test.note" });
  });

  it("등록하지 않은 종류는 부탁할 수 없다", () => {
    expect(() => enqueue(db, { kind: "study.x", ref: "a" })).toThrow();
    expect(() => enqueue(db, { kind: "constructor", ref: "a" })).toThrow();
  });
});

describe("점유와 저장", () => {
  it("점유가 끝나면 다시 나가고, 늦게 온 첫 결과는 버린다", async () => {
    await ask("a");
    const first = (await claim())!;
    expect(await claim()).toBeNull();
    await pass();
    const second = (await claim())!;
    expect(second.id).toBe(first.id);
    await expect(done(first, "늦음")).rejects.toMatchObject({ status: 409 });
    await done(second, "제때");
    await expect(done(first, "늦음")).rejects.toMatchObject({ status: 409 });
    expect(await labels()).toEqual(["a-제때"]);
  });

  it("점유가 끝났어도 아무도 안 가져갔으면 결과를 받는다", async () => {
    await ask("a");
    const j = (await claim())!;
    await pass();
    await done(j, "조금-늦음");
    expect(await labels()).toEqual(["a-조금-늦음"]);
  });

  it("같은 결과를 여러 번, 동시에 보내도 한 번만 남고 모두 성공이다", async () => {
    await ask("a");
    const j = (await claim())!;
    await Promise.all(Array.from({ length: 6 }, () => done(j, "ok")));
    await done(j, "ok");
    expect(await labels()).toEqual(["a-ok"]);
    expect(await row("a")).toMatchObject({ status: "done", input: "null" });
  });

  it("두 번까지 다시 하고 실패로 닫는다. 다시 할 때까지 기다린다", async () => {
    await ask("a");
    for (let n = 1; n <= 3; n++) {
      const j = (await claim())!;
      await fails(j);
      await fails(j);
      expect((await row("a")).attempts).toBe(n);
      expect(await claim()).toBeNull();
      if (n < 3) expect((await row("a")).status).toBe("queued");
      await pass();
    }
    expect(await claim()).toBeNull();
    expect(await row("a")).toMatchObject({ status: "failed", error: "crash" });
    expect(await labels()).toEqual(["a-failed"]);
  });

  it("거절은 다시 하지 않는다", async () => {
    await ask("a");
    await fails((await claim())!, "refused");
    expect(await row("a")).toMatchObject({ status: "failed", error: "refused", attempts: 1 });
  });

  it("실행기가 세 번 죽으면 실패로 닫는다", async () => {
    await ask("a");
    for (let n = 0; n < 3; n++) {
      expect(await claim()).not.toBeNull();
      await pass();
    }
    expect(await claim()).toBeNull();
    expect(await row("a")).toMatchObject({ status: "failed", error: "crash" });
    expect(await labels()).toEqual(["a-failed"]);
  });

  it("되돌려 놓으면 횟수를 세지 않고 바로 다시 나간다", async () => {
    await ask("a");
    for (let n = 0; n < 5; n++) {
      const j = (await claim())!;
      await reportJob(db, j.id, { claim: j.claim, release: true }, 10);
    }
    expect(await row("a")).toMatchObject({ status: "queued", attempts: 0 });
  });

  it("모양이 틀리거나 큰 결과는 저장하지 않고 점유도 그대로다", async () => {
    await ask("a");
    const j = (await claim())!;
    await expect(done(j, 1)).rejects.toMatchObject({ status: 400 });
    await expect(reportJob(db, j.id, { claim: j.claim, result: "x" }, 1001)).rejects.toMatchObject({ status: 413 });
    expect((await row("a")).status).toBe("running");
    await done(j, "ok");
    expect(await labels()).toEqual(["a-ok"]);
  });

  it("종류의 guard에 막히면 다시 읽고 저장한다", async () => {
    let tries = 0;
    KINDS["test.note"] = () => ({ apply: (db) => [guard(db, sql`${++tries} > 1`)] });
    await ask("a");
    await done((await claim())!, "ok");
    KINDS["test.note"] = () => note;
    expect(tries).toBe(2);
    expect((await row("a")).status).toBe("done");
  });
});

describe("다시 부탁하기", () => {
  it("대기 중에 여러 번 부탁하면 마지막 자료로 한 번만 돈다", async () => {
    await ask("a", 1, 1);
    await ask("a", 2, 0);
    await ask("a", 3, 1);
    expect(await row("a")).toMatchObject({ priority: 0 });
    const j = (await claim())!;
    expect(j.input).toBe(3);
    await done(j, "ok");
    expect(await claim()).toBeNull();
  });

  it("진행 중에 부탁하면 끝난 뒤 최신 자료로 한 번 더 돈다. 둘이 동시에 돌지 않는다", async () => {
    await ask("a", "처음");
    const first = (await claim())!;
    await ask("a", "둘째");
    await ask("a", "셋째");
    expect(await claim()).toBeNull();
    await done(first, "1");
    await done(first, "1");
    expect((await jobStatus(db, "test.note", "a"))?.status).toBe("queued");
    const second = (await claim())!;
    expect(second.input).toBe("셋째");
    await expect(done(first, "1")).rejects.toMatchObject({ status: 409 });
    await done(second, "2");
    expect(await claim()).toBeNull();
    expect(await labels()).toEqual(["a-1", "a-2"]);
  });

  it.each(["refused", "crash"] as const)("진행 중이던 것이 %s로 실패해도 새 부탁은 처음부터 돈다", async (error) => {
    await ask("a", 1);
    const j = (await claim())!;
    await ask("a", 2);
    await fails(j, error);
    expect(await row("a")).toMatchObject({ status: "queued", attempts: 0, error: null });
    expect((await claim())!.input).toBe(2);
    expect(await labels()).toEqual([]);
  });

  it("부탁과 결과 저장이 동시에 와도 부탁이 사라지지 않는다", async () => {
    for (let n = 0; n < 15; n++) {
      await ask(`a${n}`, "처음");
      const j = (await claim())!;
      await Promise.all([done(j, "1"), ask(`a${n}`, "다시")]);
      const again = await claim();
      expect(again?.input).toBe("다시");
      await done(again!, "2");
    }
  });

  it("끝난 뒤의 부탁은 새 작업이다", async () => {
    await ask("a");
    await done((await claim())!, "1");
    await ask("a");
    expect((await jobStatus(db, "test.note", "a"))?.status).toBe("queued");
    await done((await claim())!, "2");
    expect(await labels()).toEqual(["a-1", "a-2"]);
  });
});

describe("실행기 상태", () => {
  const seen = async () => (await db.select().from(jobRunner))[0];
  it("소식이 없으면 off, 오면 그 상태와 로그인 만료일", async () => {
    await ask("a");
    const runner = async () => (await jobStatus(db, "test.note", "a"))!.runner;
    expect(await runner()).toEqual({ state: "off", loginExpiresAt: null });
    const loginExpiresAt = "2026-12-25T11:01:22.297Z";
    await claim({}, { loginExpiresAt });
    expect(await runner()).toEqual({ state: "ok", loginExpiresAt });
    await claim({}, { state: "login" });
    expect(await runner()).toEqual({ state: "login", loginExpiresAt: null });
    await d1.prepare("update job_runner set seen_at = strftime('%Y-%m-%d %H:%M:%f', 'now', '-4 minutes')").run();
    expect((await runner()).state).toBe("off");
    expect(await jobStatus(db, "test.note", "없음")).toBeNull();
  });

  it("상태가 그대로면 1분 안에는 다시 쓰지 않는다", async () => {
    await claim({});
    const { seenAt } = await seen();
    await new Promise((r) => setTimeout(r, 5));
    await claim({});
    expect((await seen()).seenAt).toBe(seenAt);
    await claim({}, { state: "limit" });
    expect((await seen()).seenAt > seenAt).toBe(true);
  });
});

describe("newb.memo", () => {
  const read = async (id: string) => (await db.select().from(s.memos).where(eq(s.memos.id, id)))[0];
  const planOf = (j: Claimed) => toPlan(MEMO_ANSWER, j.input as Parameters<typeof toPlan>[1]);
  /** 메모가 만든 것만 (목데이터와 섞이지 않게) */
  const made = async () => ({
    items: (await db.select().from(s.items)).filter((i) => ["주간 회의", "보고서 초안 쓰기", "양식 받기", "확인: 결재선이 누구인지"].includes(i.title)),
    cautions: await db.select().from(s.cautions).where(eq(s.cautions.point, MEMO_ANSWER.cautions[0].point)),
    revisions: await db.select().from(s.wikiRevisions).where(eq(s.wikiRevisions.message, "메모 내용 반영")),
  });

  it("메모를 쓴 날과 위키 목록을 넘기고, 결과로 항목·주의할 점·위키 변경을 만든다", async () => {
    await seedDemo(db);
    await memos.addMemo(db, { id: "m-new", text: "낼 10시 회의" });
    await db.update(s.memos).set({ at: "2026-12-12 23:50:00" }).where(eq(s.memos.id, "m-new"));
    const j = (await claim())!;
    expect(j.input).toMatchObject({ text: "낼 10시 회의", date: "2026-12-12" });
    expect((j.input as { pages: unknown[] }).pages).toContainEqual(expect.objectContaining({ slug: "corporate-card" }));
    const plan = planOf(j);
    await Promise.all([done(j, plan), done(j, plan)]);

    const memo = await read("m-new");
    expect(memo.status).toBe("done");
    expect(memo.result?.actions.map((a) => a.kind)).toEqual(["add_caution", "create_event", "create_task", "create_task", "ask", "ask", "update_wiki"]);
    const { items, cautions, revisions } = await made();
    expect(items).toHaveLength(4);
    expect(items.find((i) => i.title === "주간 회의")).toMatchObject({ kind: "event", startAt: "2026-12-13 10:00:00", endAt: "2026-12-13 11:00:00", allDay: false, location: "회의실 A", priority: null, status: null });
    // 없는 날짜(2/31)는 메모를 쓴 날로
    expect(items.find((i) => i.title === "양식 받기")).toMatchObject({ due: "2026-12-12", status: "waiting", waitingFor: "선임님께 최신 양식 위치", priority: "P2" });
    expect(cautions).toMatchObject([{ byRole: "팀장님", sourceKind: "memo", sourceId: "m-new", intervalDays: 1, archived: false }]);

    // 같은 문서의 두 줄은 확인 대기인 변경 하나로, 본문은 그대로 두고
    expect(revisions).toHaveLength(1);
    const [rev] = revisions;
    expect(rev).toMatchObject({ status: "pending", author: "claude", conflicts: [] });
    expect(rev.after.body).toBe(`${rev.before.body}\n\n## 메모에서 추가\n- 영수증은 쓴 날에 올린다\n- 주말에는 쓰지 않는다`);
    expect(memo.result?.actions.at(-1)?.revisionId).toBe(rev.id);
    const body = async () => (await db.select().from(s.wikiPages).where(eq(s.wikiPages.slug, "corporate-card")))[0].body;
    expect(await body()).toBe(rev.before.body);
    expect(await applyRevision(db, rev.id)).toBe(true);
    expect(await body()).toBe(rev.after.body);
  });

  it("정리하는 사이 지운 메모는 작업도 없어지고 결과는 버린다", async () => {
    await memos.addMemo(db, { id: "m1", text: "x" });
    const j = (await claim())!;
    await memos.deleteMemo(db, "m1");
    await expect(done(j, planOf(j))).rejects.toMatchObject({ status: 409 });
    expect(await made()).toEqual({ items: [], cautions: [], revisions: [] });
    expect(await db.select().from(jobs)).toEqual([]);
    await memos.addMemo(db, { id: "m2", text: "x" });
    await memos.deleteMemo(db, "m2");
    expect(await claim()).toBeNull();
  });

  it("끝내 실패하면 메모가 실패로 바뀌고, 다시 정리를 누르면 한 번만 맡긴다", async () => {
    await memos.addMemo(db, { id: "m1", text: "x" });
    expect(await memos.retryMemo(db, "m1")).toBe(false);
    await fails((await claim())!, "refused");
    expect((await read("m1")).status).toBe("failed");
    expect((await Promise.all([memos.retryMemo(db, "m1"), memos.retryMemo(db, "m1")])).filter(Boolean)).toHaveLength(1);
    const j = (await claim())!;
    await done(j, planOf(j));
    expect((await read("m1")).status).toBe("done");
    expect(await claim()).toBeNull();
    expect((await made()).items).toHaveLength(4);
  });

  it("진행 중에 또 맡겨도 두 번 돌지 않는다 (항목이 겹치지 않게)", async () => {
    await memos.addMemo(db, { id: "m1", text: "x" });
    const j = (await claim())!;
    await enqueue(db, { kind: "newb.memo", ref: "m1" });
    await done(j, planOf(j));
    expect(await claim()).toBeNull();
    // 끝난 메모에 작업이 잘못 생겨도 할 일이 없으면 지운다
    await enqueue(db, { kind: "newb.memo", ref: "m1" });
    expect(await claim()).toBeNull();
    expect((await made()).items).toHaveLength(4);
  });

  it("모양이 다른 결과는 거절한다", async () => {
    await memos.addMemo(db, { id: "m1", text: "x" });
    const j = (await claim())!;
    for (const bad of [null, "글", {}, { ...planOf(j), events: "x" }, { ...planOf(j), asks: Array(21).fill("x") }]) await expect(done(j, bad)).rejects.toMatchObject({ status: 400 });
    expect((await read("m1")).status).toBe("processing");
  });

  it("너무 긴 문서에는 넣지 않고 그렇다고 알린다", async () => {
    await seedDemo(db);
    await db.update(s.wikiPages).set({ body: "가".repeat(270_000) }).where(eq(s.wikiPages.slug, "corporate-card"));
    await memos.addMemo(db, { id: "m-new", text: "x" });
    const j = (await claim())!;
    await done(j, planOf(j));
    const last = (await read("m-new")).result!.actions.at(-1)!;
    expect(last.label).toContain("넣지 못함");
    expect(last.revisionId).toBeUndefined();
    expect((await made()).revisions).toEqual([]);
  });
});
