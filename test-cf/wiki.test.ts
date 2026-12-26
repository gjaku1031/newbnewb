import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { D1Database } from "@cloudflare/workers-types";
import { checksOf } from "@/lib/wikiChecks";
import type { PageContent } from "@/lib/wikiTypes";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import type { Db } from "@/worker/db/client";
import * as s from "@/worker/db/schema";
import * as wiki from "@/worker/services/wiki";
import { appendLines } from "@/worker/services/wikiWrite";
import { loadWork, loadWorkspace } from "@/worker/services/workspace";
import { testDb } from "./d1";
import { clear, seedDemo } from "./seed";

/** 위키 글과 주석 */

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
const load = async () => JSON.parse(await loadWorkspace(d1)) as WorkspaceSnapshot;
const pageOf = async (of = slug) => (await load()).wiki.pages.find((p) => p.slug === of)!;
const content = async (): Promise<PageContent> => {
  const { title, summary, body } = await pageOf();
  return { title, summary, body };
};
const rewrite = async (before: PageContent, after: PageContent, of = slug) => {
  const [first, ...rest] = wiki.rewritePage(db, of, before, after);
  await db.batch([first, ...rest]);
};
const comment = async (id: string) => (await load()).wiki.comments.find((c) => c.id === id);

it("고치면 글·링크·갱신일이 바로 바뀌고 다른 문서는 그대로다", async () => {
  const others = (await load()).wiki.pages.filter((p) => p.slug !== slug);
  const body = "# 새 본문\n[[corporate-card]] [[아님]] [[not-yet|아직]] [[corporate-card|또]] [[weekly-report]] '따옴표'";
  await rewrite(await content(), { title: "새 제목", summary: "새 요약", body });
  const page = await pageOf();
  expect(page).toMatchObject({ title: "새 제목", summary: "새 요약", body, links: ["corporate-card", "not-yet"] });
  expect(page.updatedAt).toBe((await load()).now.slice(0, 10));
  expect((await load()).wiki.pages.filter((p) => p.slug !== slug)).toEqual(others);
});

it("읽은 뒤 문서가 바뀌었으면 글도 링크도 덮어쓰지 않는다. 동시에 고쳐도 하나만 들어간다", async () => {
  const before = await content();
  await rewrite(before, { ...before, summary: "먼저" });
  const now = await pageOf();
  await rewrite(before, { ...before, body: "늦은 본문 [[erp-expense]]" });
  expect(await pageOf()).toEqual(now);

  const start = await content();
  await Promise.all(Array.from({ length: 5 }, (_, i) => rewrite(start, { ...start, body: `본문 ${i} [[link-${i}]]` })));
  const { body, links } = await pageOf();
  expect(links).toEqual([`link-${/^본문 (\d)/.exec(body)![1]}`]);
});

it("줄 덧붙이기: 여러 문서에 한 번에, 두 번째부터는 같은 제목 아래에. 없는 문서는 건너뛴다", async () => {
  const { body } = await content();
  await appendLines(db, [{ slug, lines: ["첫  줄\n이어서", "둘째 줄"] }, { slug: "no-such", lines: ["버림"] }, { slug: "corporate-card", lines: ["카드"] }]);
  await appendLines(db, [{ slug, lines: ["셋째 줄"] }]);
  expect((await content()).body).toBe(`${body}\n\n## 알려준 내용\n- 첫 줄 이어서\n- 둘째 줄\n- 셋째 줄`);
  expect((await pageOf("corporate-card")).body).toMatch(/## 알려준 내용\n- 카드$/);
});

it("주석을 고치면 지난 메모가 지워지고, 지우면 사라진다", async () => {
  await wiki.addComment(db, { id: "k1", slug, anchor: { quote: "따옴표 \"", line: 0 }, text: "처음" });
  await db.update(s.wikiComments).set({ note: "찾지 못함" });
  await wiki.updateComment(db, "k1", "고침");
  expect(await comment("k1")).toEqual({ id: "k1", slug, anchor: { quote: "따옴표 \"", line: 0 }, text: "고침", at: expect.any(String), status: "open" });
  await wiki.deleteComment(db, "k1");
  expect(await comment("k1")).toBeUndefined();
});

it("처리 중인 일의 목록만 묻는다", async () => {
  expect(await loadWork(d1)).toBe("[]");
  await db.insert(s.memos).values({ id: "mw", text: "t", at: "2026-12-12 09:00:00", status: "processing" });
  await db.update(s.sources).set({ wikiStatus: "processing" }).where(eq(s.sources.id, "s1"));
  expect(JSON.parse(await loadWork(d1)).sort()).toEqual(["mw", "s1"].sort());
});

it("덧붙인 줄은 맨 아래 '확인할 것' 앞에 들어간다", async () => {
  await db.update(s.wikiPages).set({ body: "- 본문\n\n## 확인할 것\n\n- **질문**: 몇 시인가?" }).where(eq(s.wikiPages.slug, slug));
  await appendLines(db, [{ slug, lines: ["첫 줄"] }]);
  await appendLines(db, [{ slug, lines: ["둘째 줄"] }]);
  const { body } = await pageOf();
  expect(body).toBe("- 본문\n\n## 알려준 내용\n- 첫 줄\n- 둘째 줄\n\n## 확인할 것\n\n- **질문**: 몇 시인가?");
  expect(checksOf({ body })).toEqual([{ kind: "질문", text: "몇 시인가?" }]);
});

it("즐겨찾기는 갱신일을 바꾸지 않고, 글을 고쳐도 남는다", async () => {
  const before = await pageOf();
  await wiki.starPage(db, slug, true);
  expect(await pageOf()).toEqual({ ...before, starred: true });
  const now = await content();
  await rewrite(now, { ...now, body: "새 글" });
  expect((await pageOf()).starred).toBe(true);
  await wiki.starPage(db, slug, false);
  expect((await pageOf()).starred).toBeUndefined();
});
