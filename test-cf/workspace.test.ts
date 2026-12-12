import { afterAll, beforeAll, expect, it } from "vitest";
import type { D1Database } from "@cloudflare/workers-types";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import type { Db } from "@/worker/db/client";
import * as s from "@/worker/db/schema";
import { loadWorkspace } from "@/worker/services/workspace";
import { eveningBriefing, morningBriefing } from "../test/fixtures/mocks/briefing";
import { cautions } from "../test/fixtures/mocks/cautions";
import { items } from "../test/fixtures/mocks/items";
import { memos } from "../test/fixtures/mocks/memos";
import { questions } from "../test/fixtures/mocks/questions";
import { rescheduleProposal } from "../test/fixtures/mocks/reschedule";
import { sources, wikiPages } from "../test/fixtures/mocks/wiki";
import { testDb } from "./d1";
import { seedDemo } from "./seed";

/** SQL이 만든 JSON이 화면 타입 그대로인지 — 넣은 목데이터와 나온 스냅샷을 통째로 비교한다 */

let db: Db;
let d1: D1Database;
let close: () => Promise<void>;
beforeAll(async () => ({ db, d1, close } = await testDb()));
afterAll(() => close());

const load = async () => JSON.parse(await loadWorkspace(d1, false)) as WorkspaceSnapshot;
/** undefined 칸을 없앤다 (JSON으로 오가면 사라지는 것과 같게) */
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const byId = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));

it("빈 DB면 빈 목록과 기본 설정", async () => {
  expect(await load()).toEqual({
    version: expect.any(Number),
    now: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
    items: [], tags: [], memos: [], questions: [], cautions: [],
    wiki: { pages: [], sources: [], revisions: [], comments: [] },
    briefing: { morning: null, evening: null },
    reschedule: null,
    claude: false,
    runner: { state: "off", loginExpiresAt: null },
    mcp: { connections: 0, lastUsedAt: null },
    settings: { morningTime: "08:00", days: [1, 2, 3, 4, 5] },
  });
});

it("넣은 데이터가 화면 모양 그대로 나온다", async () => {
  await seedDemo(db);
  const ws = await load();
  const slugs = new Set(wikiPages.map((p) => p.slug));
  const tagIds = new Set(ws.tags.map((t) => t.id));
  expect(byId(ws.items)).toEqual(byId(plain(items.map((i) => ({ ...i, allDay: i.allDay || undefined, tags: i.tags.filter((t) => tagIds.has(t)), wikiRefs: i.wikiRefs.filter((w) => slugs.has(w)) })))));
  expect(ws.wiki.pages.map(({ historyAt, ...p }) => (expect(historyAt).toBeTruthy(), p)).sort((a, b) => a.slug.localeCompare(b.slug))).toEqual(plain([...wikiPages].sort((a, b) => a.slug.localeCompare(b.slug))));
  expect(byId(ws.wiki.sources)).toEqual(byId(sources.map((x) => ({ ...plain(x), hasText: false }))));
  // 시드의 변경은 모두 끝난 것이라 오지 않는다 (이력은 wiki.test.ts에서)
  expect(ws.wiki.revisions).toEqual([]);
  expect(byId(ws.memos)).toEqual(byId(plain(memos)));
  expect(byId(ws.questions)).toEqual(byId(plain(questions)));
  // 시드는 주의할 점의 위키·태그 연결을 넣지 않는다 (아래에서 따로)
  expect(byId(ws.cautions)).toEqual(byId(plain(cautions.map((c) => ({ ...c, wikiRefs: [], tags: [] })))));
  expect(ws.briefing).toEqual(plain({ morning: morningBriefing, evening: eveningBriefing }));
  expect(ws.reschedule).toEqual(plain(rescheduleProposal));
});

it("서버 전용 값(자료 제공자·내부 메모)은 나가지 않는다", async () => {
  expect(await loadWorkspace(d1, false)).not.toMatch(/비공개|internalNotes|author_name/);
});

it("드문 값: 주석 위치 없음, 원본 정리 결과, 연결된 Claude, 끝난 재배치, 순서", async () => {
  const slug = wikiPages[0].slug;
  const past = "2020-01-01 00:00:00.000";
  const future = "2999-01-01 00:00:00.000";
  const token = { kind: "access" as const, clientId: "c", expiresAt: future };
  await db.batch([
    db.insert(s.wikiComments).values({ id: "c1", slug, anchor: null, text: "전체", at: "2026-12-01 09:00:00", status: "open" }),
    db.insert(s.wikiComments).values({ id: "c2", slug, anchor: { quote: "q", line: 3 }, text: "줄", at: "2026-12-01 10:00:00", status: "open", note: "메모" }),
    db.insert(s.sources).values({ id: "up", title: "올린 것", type: "note", fileType: "pdf", addedOn: "2026-12-01", objectKey: "k", wikiStatus: "done", wikiResult: { created: ["a"], updated: [], note: undefined } }),
    db.insert(s.sources).values({ id: "new", title: "방금 저장한 것", type: "note", fileType: "docx", addedOn: "2026-12-02", wikiStatus: "waiting" }),
    db.insert(s.sourceTexts).values([{ sourceId: "up", part: 0, text: "비공개 글자" }, { sourceId: "new", part: 0, text: "비공개 글자" }, { sourceId: "new", part: 1, text: "비공개 글자" }]),
    db.insert(s.oauthClients).values({ id: "c", name: "Claude", redirectUris: [] }),
    db.insert(s.oauthTokens).values({ ...token, tokenHash: "1", grantId: "g1", lastUsedAt: "2026-12-02 00:00:00.000" }),
    db.insert(s.oauthTokens).values({ ...token, tokenHash: "2", grantId: "g1" }),
    db.insert(s.oauthTokens).values({ ...token, tokenHash: "3", grantId: "g2", lastUsedAt: "2026-12-03 00:00:00.000" }),
    db.insert(s.oauthTokens).values({ ...token, tokenHash: "4", grantId: "g3", expiresAt: past }),
    db.insert(s.cautionWiki).values({ cautionId: cautions[0].id, slug: wikiPages[1].slug, sort: 0 }),
    db.insert(s.cautionWiki).values({ cautionId: cautions[0].id, slug: wikiPages[0].slug, sort: 1 }),
    db.insert(s.cautionTags).values({ cautionId: cautions[0].id, tagId: "report", sort: 0 }),
    db.insert(s.userSettings).values({ id: 1, morningTime: "07:30", days: [0, 6] }),
    db.update(s.rescheduleProposals).set({ appliedAt: "2026-12-04 08:15:00" }),
  ]);
  const ws = await load();
  expect(ws.wiki.comments).toEqual([
    { id: "c1", slug, anchor: null, text: "전체", at: "2026-12-01T09:00", status: "open" },
    { id: "c2", slug, anchor: { quote: "q", line: 3 }, text: "줄", at: "2026-12-01T10:00", status: "open", note: "메모" },
  ]);
  expect(ws.wiki.sources.find((x) => x.id === "up")).toEqual({
    id: "up", title: "올린 것", type: "note", fileType: "pdf", addedAt: "2026-12-01", hasText: true, wiki: { status: "done", created: ["a"], updated: [] },
  });
  expect(ws.wiki.sources.find((x) => x.id === "new")).toEqual({
    id: "new", title: "방금 저장한 것", type: "note", fileType: "docx", addedAt: "2026-12-02", hasText: true, wiki: { status: "waiting" },
  });
  expect(ws.mcp).toEqual({ connections: 2, lastUsedAt: "2026-12-03 00:00:00.000" });
  const caution = ws.cautions.find((c) => c.id === cautions[0].id);
  expect([caution?.wikiRefs, caution?.tags]).toEqual([[wikiPages[1].slug, wikiPages[0].slug], ["report"]]);
  expect(ws.settings).toEqual({ morningTime: "07:30", days: [0, 6] });
  expect(ws.reschedule?.appliedAt).toBe("2026-12-04T08:15");
  expect(JSON.stringify(ws)).not.toContain("비공개 글자");
});
