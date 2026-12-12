import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { D1Database } from "@cloudflare/workers-types";
import type { PageContent, Revision } from "@/lib/wikiTypes";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import type { Db } from "@/worker/db/client";
import * as s from "@/worker/db/schema";
import * as wiki from "@/worker/services/wiki";
import { loadHistory, loadWork, loadWorkspace } from "@/worker/services/workspace";
import { seedRevisions } from "../test/fixtures/mocks/wikiRevisions";
import { testDb } from "./d1";
import { clear, seedDemo } from "./seed";

/** 위키 변경 관리 — 잠금이 없는 D1에서 동시에 눌러도 어긋나지 않는지 */

let db: Db;
let d1: D1Database;
let close: () => Promise<void>;
beforeAll(async () => ({ db, d1, close } = await testDb()));
afterAll(() => close());
beforeEach(async () => {
  await clear(db);
  await seedDemo(db);
});

const slug = "weekly-report";
const load = async () => JSON.parse(await loadWorkspace(d1, false)) as WorkspaceSnapshot;
const pageOf = async () => (await load()).wiki.pages.find((p) => p.slug === slug)!;
const content = async (): Promise<PageContent> => {
  const { title, summary, body } = await pageOf();
  return { title, summary, body };
};
const history = async (of = slug) => JSON.parse(await loadHistory(d1, of)) as Revision[];
const revision = async (id: string) => (await history()).find((r) => r.id === id)!;
const comment = async (id: string) => (await load()).wiki.comments.find((c) => c.id === id)!;
const together = <T>(n: number, fn: (i: number) => Promise<T>) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));
const submit = async (change: Partial<PageContent>, more: Partial<wiki.RevisionInput> = {}) => {
  const before = await content();
  return wiki.submitRevision(db, { slug, before, after: { ...before, ...change }, message: "수정", ...more });
};

describe("제출", () => {
  it("새 버전이 검토 중으로 생기고, 문서는 아직 그대로다", async () => {
    const before = await content();
    const r = await submit({ summary: "새 요약" }, { message: "  ", edits: [{ commentId: "c", note: "n", applied: true }] });
    expect(r.version).toBe(3);
    expect(await revision(r.id)).toEqual({
      id: r.id, slug, version: 3, at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/), author: "me", status: "reviewing", message: "내용 수정",
      before, after: { ...before, summary: "새 요약" }, conflicts: [], edits: [{ commentId: "c", note: "n", applied: true }],
    });
    expect(await content()).toEqual(before);
  });

  it("같은 문서에 동시에 제출해도 버전 번호가 겹치지 않고 모두 남는다", async () => {
    const before = await content();
    const made = await together(10, (i) => wiki.submitRevision(db, { slug, before, after: { ...before, summary: `동시 ${i}` }, message: `${i}` }));
    expect(made.map((r) => r.version).sort((a, b) => a - b)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (const [i, r] of made.entries()) expect((await revision(r.id)).after.summary).toBe(`동시 ${i}`);
  });

  it("없는 문서에는 만들지 않는다", async () => {
    const before = await content();
    await expect(wiki.submitRevision(db, { slug: "no-such", before, after: before, message: "" })).rejects.toThrow(wiki.WikiError);
  });
});

describe("반영", () => {
  it("문서·링크·갱신일이 바뀌고, 이 변경의 주석만 닫힌다", async () => {
    await wiki.addComment(db, { id: "a1", slug, anchor: { quote: "q", line: 1 }, text: "고쳐 주세요" });
    await wiki.addComment(db, { id: "a2", slug, anchor: null, text: "다른 주석" });
    const body = "# 새 본문\n[[corporate-card]] [[아님]] [[not-yet|아직]] [[corporate-card|또]] [[weekly-report]] '따옴표'";
    const r = await submit({ title: "새 제목", summary: "새 요약", body }, { commentIds: ["a1"], author: "claude" });
    expect(await comment("a1")).toMatchObject({ status: "requested", revisionId: r.id });

    expect(await wiki.applyRevision(db, r.id)).toBe(true);
    const page = await pageOf();
    expect(page).toMatchObject({ title: "새 제목", summary: "새 요약", body, links: ["corporate-card", "not-yet"] });
    expect(page.updatedAt).toBe((await load()).now.slice(0, 10));
    expect((await revision(r.id)).status).toBe("applied");
    expect([(await comment("a1")).status, (await comment("a2")).status]).toEqual(["applied", "open"]);
  });

  it("동시에 여러 번 눌러도 한 번만 반영되고, 확인 대기로 돌아가지 않는다", async () => {
    for (let round = 0; round < 5; round++) {
      const r = await submit({ summary: `요약 ${round}` });
      const results = await together(8, () => wiki.applyRevision(db, r.id));
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await wiki.applyRevision(db, r.id)).toBe(false);
      expect(await revision(r.id)).toMatchObject({ status: "applied", conflicts: [] });
      expect((await content()).summary).toBe(`요약 ${round}`);
    }
  });

  it("만든 뒤 문서가 바뀌었으면 덮어쓰지 않고 확인 대기로 돌린다", async () => {
    const old = { ref: { kind: "page" as const, slug: "corporate-card", title: "카드" }, excerpt: "a", changed: "b", reason: "먼저 찾은 모순" };
    const a = await submit({ summary: "A" });
    const b = await submit({ summary: "B" });
    await db.update(s.wikiRevisions).set({ conflicts: [old] }).where(eq(s.wikiRevisions.id, b.id));
    expect(await wiki.applyRevision(db, a.id)).toBe(true);
    // 몇 번을 눌러도 덮어쓰지 않고, 표시도 하나만
    for (let i = 0; i < 2; i++) expect(await wiki.applyRevision(db, b.id)).toBe(false);
    expect((await content()).summary).toBe("A");
    const stale = await revision(b.id);
    expect(stale.status).toBe("pending");
    expect(stale.conflicts).toEqual([expect.objectContaining({ ref: { kind: "self", title: "문서가 바뀜" } }), old]);
  });

  it("같은 문서의 변경 여러 개를 동시에 반영하면 하나만 들어가고 나머지는 확인 대기", async () => {
    const before = await content();
    const made = await together(5, (i) => wiki.submitRevision(db, { slug, before, after: { ...before, body: `본문 ${i}` }, message: `${i}` }));
    const results = await Promise.all(made.map((r) => wiki.applyRevision(db, r.id)));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await content()).body).toBe(`본문 ${results.indexOf(true)}`);
    const list = await history();
    expect(made.map((r) => list.find((x) => x.id === r.id)!.status)).toEqual(results.map((ok) => (ok ? "applied" : "pending")));
  });

  it("고치기 시작한 뒤 바뀐 문서에 늦게 제출한 변경도 덮어쓰지 않는다", async () => {
    const before = await content();
    const first = await submit({ summary: "먼저" });
    await wiki.applyRevision(db, first.id);
    const late = await wiki.submitRevision(db, { slug, before, after: { ...before, body: "늦은 본문" }, message: "늦음" });
    expect(await wiki.applyRevision(db, late.id)).toBe(false);
    expect((await content()).summary).toBe("먼저");
  });
});

describe("취소", () => {
  it("이 변경의 주석만 다시 열리고, 취소한 변경은 반영되지 않는다", async () => {
    await wiki.addComment(db, { id: "b1", slug, anchor: null, text: "하나" });
    const r = await submit({ summary: "X" }, { commentIds: ["b1"] });
    await wiki.cancelRevision(db, r.id);
    expect((await revision(r.id)).status).toBe("cancelled");
    const c = await comment("b1");
    expect([c.status, c.revisionId]).toEqual(["open", undefined]);
    expect(await wiki.applyRevision(db, r.id)).toBe(false);
    expect((await content()).summary).not.toBe("X");
  });

  it("반영과 취소를 동시에 누르면 한쪽만 이기고 문서·주석이 그 결과와 맞는다", async () => {
    for (let round = 0; round < 10; round++) {
      const id = `race-${round}`;
      await wiki.addComment(db, { id, slug, anchor: null, text: "경쟁" });
      const r = await submit({ summary: `경쟁 ${round}` }, { commentIds: [id] });
      const jobs = [() => wiki.applyRevision(db, r.id), () => wiki.cancelRevision(db, r.id)];
      const [first, second] = round % 2 ? jobs : jobs.reverse();
      await Promise.all([first(), second()]);
      const { status } = await revision(r.id);
      expect(["applied", "cancelled"]).toContain(status);
      expect((await comment(id)).status).toBe(status === "applied" ? "applied" : "open");
      expect((await content()).summary === `경쟁 ${round}`).toBe(status === "applied");
    }
  });
});

it("주석을 고치면 지난 메모가 지워지고, 지우면 사라진다", async () => {
  await wiki.addComment(db, { id: "k1", slug, anchor: { quote: "따옴표 \"", line: 0 }, text: "처음" });
  await db.update(s.wikiComments).set({ note: "찾지 못함" });
  await wiki.updateComment(db, "k1", "고침");
  expect(await comment("k1")).toEqual({ id: "k1", slug, anchor: { quote: "따옴표 \"", line: 0 }, text: "고침", at: expect.any(String), status: "open" });
  await wiki.deleteComment(db, "k1");
  expect(await comment("k1")).toBeUndefined();
});

it("복습했음 → 간격 2배, 되돌리기", async () => {
  const before = (await pageOf()).review;
  const { prev, next } = await wiki.markReviewed(db, slug);
  expect(prev).toEqual(before);
  expect(next).toMatchObject({ intervalDays: Math.min(60, before.intervalDays * 2), reviewCount: before.reviewCount + 1 });
  expect((await pageOf()).review).toEqual(next);
  await wiki.setReview(db, slug, prev);
  expect((await pageOf()).review).toEqual(before);
});

describe("작업공간에는 이력 전문이 없다", () => {
  it("끝난 변경은 빠지고, 진행 중이거나 메모가 가리키는 변경만 가볍게 온다", async () => {
    expect((await load()).wiki.revisions).toEqual([]);
    const r = await submit({ title: "바뀔 제목" });
    await db.insert(s.memos).values({
      id: "mr", text: "t", at: "2026-12-12 09:00:00", status: "done", result: { cleaned: "", actions: [{ kind: "update_wiki", label: "", revisionId: "corporate-card-v3" }] },
    });
    const { revisions } = (await load()).wiki;
    expect(revisions.map((x) => [x.id, x.status])).toEqual([["corporate-card-v3", "applied"], [r.id, "reviewing"]]);
    expect(revisions[1]).toEqual({ id: r.id, slug, version: 3, at: expect.any(String), status: "reviewing", message: "수정", after: { title: "바뀔 제목" }, conflicts: [] });
  });

  it("문서의 이력을 열면 전문이 온다", async () => {
    expect(await history("corporate-card")).toEqual(JSON.parse(JSON.stringify(seedRevisions().filter((r) => r.slug === "corporate-card"))));
    expect(await history("no-such")).toEqual([]);
  });

  it("이력이 바뀌면 문서의 historyAt도 바뀐다 (화면이 다시 받을 때를 아는 값)", async () => {
    const seen = new Set([(await pageOf()).historyAt]);
    const r = await submit({ summary: "Z" });
    seen.add((await pageOf()).historyAt);
    await new Promise((done) => setTimeout(done, 5));
    await wiki.applyRevision(db, r.id);
    seen.add((await pageOf()).historyAt);
    expect(seen.size).toBe(3);
  });

  it("처리 중인 일의 목록만 묻는다", async () => {
    expect(await loadWork(d1)).toBe("[]");
    const r = await submit({ summary: "W" });
    await db.insert(s.memos).values({ id: "mw", text: "t", at: "2026-12-12 09:00:00", status: "processing" });
    await db.update(s.sources).set({ wikiStatus: "processing" }).where(eq(s.sources.id, "s1"));
    expect(JSON.parse(await loadWork(d1)).sort()).toEqual([r.id, "mw", "s1"].sort());
    await wiki.cancelRevision(db, r.id);
    expect(JSON.parse(await loadWork(d1))).not.toContain(r.id);
  });
});
