import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Item } from "@/lib/types";
import { softAuthenticator } from "./authenticator";
import { client, startServer, type Server } from "./server";

let server: Server;
beforeAll(async () => void (server = await startServer(8799)));
afterAll(() => server?.stop());

async function register(invite: string) {
  const c = client(server.origin);
  const device = softAuthenticator(server.origin);
  const started = await c.call("/api/auth/register/start", { invite });
  expect(started.data.ok).toBe(true);
  const { challengeId, options } = started.data.data;
  const response = device.register(options.challenge);
  return { c, device, finish: () => c.call("/api/auth/register/finish", { challengeId, response, invite }) };
}

async function signedIn() {
  const r = await register(server.invite());
  expect((await r.finish()).data).toEqual({ ok: true, data: null });
  return r;
}

const item: Item = {
  id: "i1", title: "주간 보고 쓰기", kind: "task", due: "2026-12-18", priority: "P1", status: "todo", tags: ["t1", "없는-태그".replace(/[^\w-]/g, "x"), "t1"],
  subItems: [{ id: "s1", title: "초안", done: true }, { id: "s2", title: "검토 'OK'", done: false }], wikiRefs: ["no-such-page"], description: "여러 줄\n\"따옴표\"", createdAt: "2026-12-12",
};

describe("로그인 전", () => {
  it.each([
    ["GET", "/api/workspace"], ["GET", "/api/settings"], ["GET", "/api/work"], ["GET", "/api/wiki/weekly-report/revisions"], ["GET", "/api/auth/me"], ["GET", "/api/health"], ["GET", "/api/sources/x/text"], ["GET", "/api/wiki/export"], ["GET", "/api/없는주소"],
    ["POST", "/api/rpc/saveItem"], ["POST", "/api/rpc/deleteItem"], ["POST", "/api/rpc/applyRevision"], ["POST", "/api/rpc/addComment"], ["POST", "/api/rpc/applyReschedule"], ["POST", "/api/rpc/removePasskey"], ["POST", "/api/rpc/없는기능"], ["POST", "/api/sources"], ["POST", "/api/mcp"],
  ])("%s %s → 401", async (method, path) => {
    const res = await client(server.origin).call(path, method === "POST" ? [] : undefined);
    expect(res.status).toBe(401);
    expect(res.data).toEqual({ error: "로그인이 필요해요" });
  });

  it("아무 쿠키나 넣어도 401", async () => {
    const res = await client(server.origin).call("/api/workspace", undefined, { Cookie: "newb_session=abcdefghijklmnop" });
    expect(res.status).toBe(401);
  });

  it("초대 없이는 등록을 시작할 수 없다", async () => {
    const res = await client(server.origin).call("/api/auth/register/start", {});
    expect(res.data).toEqual({ ok: false, error: expect.stringContaining("초대 링크") });
  });
});

describe("로그인 마침의 입력", () => {
  it("형식이 틀린 요청은 거절하고, 남의 주소·바뀐 서명·남의 열쇠로는 로그인되지 않는다", async () => {
    const { device } = await signedIn();
    const other = softAuthenticator(server.origin);
    const evil = softAuthenticator("https://evil.example");
    const anonymous = client(server.origin);
    const start = async () => (await anonymous.call("/api/auth/login/start", {})).data.data as { challengeId: string; options: { challenge: string } };
    const finish = (body: unknown) => anonymous.call("/api/auth/login/finish", body);

    const { challengeId, options } = await start();
    const good = device.login(options.challenge);
    for (const body of [null, [], {}, { challengeId }, { challengeId: "x", response: good }, { challengeId, response: { ...good, id: "" } }, { challengeId, response: { ...good, id: "a".repeat(1401) } },
      { challengeId, response: { ...good, type: "password" } }, { challengeId, response: { ...good, response: { ...good.response, clientDataJSON: 1 } } }, { challengeId, response: { ...good, clientExtensionResults: null } }])
      expect((await finish(body)).data, JSON.stringify(body)?.slice(0, 60)).toEqual({ ok: false, error: "요청 형식이 올바르지 않아요." });

    // 형식은 맞지만 검증에서 떨어지는 것들 — 시도마다 도전값은 쓰고 없어진다
    const tries: ((challenge: string) => unknown)[] = [
      (c) => ({ ...evil.login(c), id: device.id, rawId: device.id }),
      (c) => ({ ...other.login(c), id: device.id, rawId: device.id }),
      () => device.login("AAAA"),
      (c) => { const r = device.login(c); return { ...r, response: { ...r.response, signature: undefined } }; },
    ];
    for (const make of tries) {
      const s = await start();
      expect((await finish({ challengeId: s.challengeId, response: make(s.options.challenge) })).data).toEqual({ ok: false, error: expect.stringContaining("Passkey를 확인하지 못했어요") });
      expect((await finish({ challengeId: s.challengeId, response: device.login(s.options.challenge) })).data).toEqual({ ok: false, error: expect.stringContaining("시간이 지났어요") });
    }
    expect(anonymous.cookie).toBe("");
    const s = await start();
    expect((await finish({ challengeId: s.challengeId, response: other.login(s.options.challenge) })).data.error).toContain("등록되지 않은");
  });
});

describe("초대 링크 동시 사용 (HTTP)", () => {
  it("서로 다른 기기가 같은 초대로 동시에 등록을 마쳐도 하나만 로그인된다", async () => {
    for (let round = 0; round < 5; round++) {
      const invite = server.invite();
      const tries = await Promise.all(Array.from({ length: 4 }, () => register(invite)));
      const results = await Promise.all(tries.map((t) => t.finish()));
      expect(results.filter((r) => r.data.ok)).toHaveLength(1);
      const access = await Promise.all(tries.map((t) => t.c.call("/api/workspace")));
      expect(access.map((a) => a.status).sort()).toEqual([200, 401, 401, 401]);
    }
  });
});

describe("로그인 → 저장 → 다시 읽기", () => {
  it("항목을 저장하면 새 세션에서도 남아 있다. 없는 태그·위키는 건너뛴다", async () => {
    const { c, device } = await signedIn();
    expect((await c.call("/api/rpc/addTag", [{ id: "t1", label: "보고", color: "#c27c0e" }])).status).toBe(200);
    expect((await c.call("/api/rpc/saveItem", [item])).status).toBe(200);

    expect((await c.call("/api/auth/logout", {})).data.ok).toBe(true);
    expect((await c.call("/api/workspace")).status).toBe(401);

    const started = await c.call("/api/auth/login/start", {});
    const { challengeId, options } = started.data.data;
    expect((await c.call("/api/auth/login/finish", { challengeId, response: device.login(options.challenge) })).data.ok).toBe(true);
    const ws = await c.call("/api/workspace");
    expect(ws.headers.get("cache-control")).toBe("no-store");
    expect(ws.data.items).toEqual([{ ...item, tags: ["t1"], wikiRefs: [] }]);

    await c.call("/api/rpc/saveItem", [{ ...item, status: "done", subItems: [] }]);
    expect((await c.call("/api/workspace")).data.items).toEqual([{ ...item, status: "done", subItems: [], tags: ["t1"], wikiRefs: [] }]);
    await c.call("/api/rpc/removeTag", ["t1"]);
    expect((await c.call("/api/workspace")).data.items[0].tags).toEqual([]);
    await c.call("/api/rpc/deleteItem", ["i1"]);
    expect((await c.call("/api/workspace")).data.items).toEqual([]);
  });

  it("항목이 150개, 하위 항목이 200개여도 저장하고 읽는다 (D1의 값 100개 제한)", async () => {
    const { c } = await signedIn();
    const subItems = Array.from({ length: 200 }, (_, i) => ({ id: `s${i}`, title: `하위 ${i}`, done: i % 2 === 0 }));
    for (let i = 0; i < 150; i++) {
      const res = await c.call("/api/rpc/saveItem", [{ ...item, id: `many-${i}`, tags: [], subItems: i === 0 ? subItems : [] }]);
      expect(res.status).toBe(200);
    }
    const { items } = (await c.call("/api/workspace")).data as { items: Item[] };
    expect(items).toHaveLength(150);
    expect(items.find((i) => i.id === "many-0")?.subItems).toEqual(subItems);
  });

  it("다른 사이트에서 온 요청·잘못된 값·아직 옮기지 않은 기능을 거절한다", async () => {
    const { c } = await signedIn();
    expect((await c.call("/api/rpc/saveItem", [item], { Origin: "https://evil.example" })).status).toBe(403);
    expect((await c.call("/api/rpc/saveItem", [item], { "Content-Type": "text/plain" })).status).toBe(415);
    expect((await c.call("/api/rpc/saveItem", [{ ...item, due: "2026-02-31" }])).status).toBe(400);
    expect((await c.call("/api/rpc/requestClaudeEdit", ["weekly-report"])).status).toBe(501);
    expect((await c.call("/api/rpc/constructor", [])).status).toBe(501);
  });
});

describe("단순 저장과 위키", () => {
  it("주의할 점·설정을 저장하고, 변경 이력과 처리 중 목록을 받는다", async () => {
    const { c } = await signedIn();
    const caution = { id: "c1", point: "결론부터", source: { kind: "manual" }, wikiRefs: [], tags: [], createdAt: "2026-12-12", review: { nextReview: "2026-12-13", intervalDays: 1 } };
    expect((await c.call("/api/rpc/saveCaution", [caution])).status).toBe(200);
    expect((await c.call("/api/rpc/reviewCaution", ["c1"])).data.intervalDays).toBe(2);
    expect((await c.call("/api/rpc/saveDashboardSettings", [{ morningTime: "07:30", days: [1] }])).status).toBe(200);
    const ws = (await c.call("/api/workspace")).data;
    expect(ws.cautions[0]).toMatchObject({ id: "c1", review: { intervalDays: 2 } });
    expect(ws.settings).toEqual({ morningTime: "07:30", days: [1] });
    expect((await c.call("/api/work")).data).toEqual([]);
    expect((await c.call("/api/wiki/weekly-report/revisions")).data).toEqual([]);
  });

  it.each([
    ["saveCaution", [{ id: "c1" }]], ["applyRevision", ["a b"]], ["addComment", [{ id: "x", slug: "../etc", anchor: null, text: "t" }]], ["updateComment", ["x", "  "]],
    ["setReview", ["a", { nextReview: "2026-02-31", intervalDays: 1, reviewCount: 0 }]], ["setQuestionFeedback", ["q", "maybe"]], ["answerMissing", ["q", -1, "답"]], ["answerMissing", ["q", "0].x", "답"]],
    ["applyReschedule", ["r", "i1"]], ["setCautionArchived", ["c", 1]], ["saveDashboardSettings", [{ morningTime: "25:00", days: [] }]],
  ])("%s: 잘못된 값 %j → 400", async (name, args) => {
    const { c } = await signedIn();
    expect((await c.call(`/api/rpc/${name}`, args)).status).toBe(400);
  });

  it("이상한 문서 주소의 이력은 400", async () => {
    const { c } = await signedIn();
    expect((await c.call("/api/wiki/A_B/revisions")).status).toBe(400);
  });
});

describe("원본 문서", () => {
  const meta = { id: "s1", title: "경비 «규정» 1/2", type: "guideline", fileType: "docx", total: 5, parts: 2 };
  const texts = ["첫 줄\n'따옴표' \"둘\" 😀\n", "\n끝"];

  it("조각을 다 보내야 문서가 생기고, 글자를 그대로 내려받는다. 다시 보내도 하나만 남는다", async () => {
    const { c } = await signedIn();
    const list = async () => (await c.call("/api/workspace")).data.wiki.sources;
    const send = (part: number, text = texts[part]) => c.call("/api/rpc/addSourceText", ["s1", part, text]);
    expect((await send(1)).status).toBe(200);
    expect((await c.call("/api/rpc/addSource", [meta])).status).toBe(409);
    expect(await list()).toEqual([]);
    expect((await c.call("/api/sources/s1/text")).status).toBe(404);

    expect((await send(0)).status).toBe(200);
    expect((await send(0, "다시 보낸 다른 글자")).status).toBe(200);
    expect((await c.call("/api/rpc/addSource", [meta])).status).toBe(200);
    expect((await c.call("/api/rpc/addSource", [{ ...meta, title: "다른 제목" }])).status).toBe(200);
    expect(await list()).toEqual([{ id: "s1", title: meta.title, type: "guideline", fileType: "docx", addedAt: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), hasText: true, wiki: { status: "waiting" } }]);

    const res = await c.call("/api/sources/s1/text");
    expect(res.data).toBe(texts.join(""));
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename*=UTF-8''${encodeURIComponent("경비 «규정» 1/2.txt")}`);
    // 정리를 기다리는 것은 처리 중이 아니다 (화면이 계속 묻지 않는다)
    expect((await c.call("/api/work")).data).toEqual([]);
    expect((await c.call("/api/settings")).data.sources).toEqual({ count: 1, bytes: Buffer.byteLength(texts.join("")) });
  });

  it("앞부분만 온 문서는 그렇게 적고, 올리다 만 조각은 하루 뒤 치운다", async () => {
    const { c } = await signedIn();
    for (const id of ["old", "now", "cut"]) await c.call("/api/rpc/addSourceText", [id, 0, "글자"]);
    server.sql("update source_texts set created_at = '2020-01-01 00:00:00.000' where source_id in ('old', 's1')");
    expect((await c.call("/api/rpc/addSource", [{ ...meta, id: "cut", total: 520_000, parts: 1 }])).status).toBe(200);
    const ws = (await c.call("/api/workspace")).data;
    expect(ws.wiki.sources.find((s: { id: string }) => s.id === "cut").wiki).toEqual({ status: "waiting", created: [], updated: [], note: "앞 30만 자만 저장했어요 (전체 520,000자)" });
    expect((await c.call("/api/rpc/addSource", [{ ...meta, id: "old", parts: 1 }])).status).toBe(409);
    expect((await c.call("/api/rpc/addSource", [{ ...meta, id: "now", parts: 1 }])).status).toBe(200);
    expect((await c.call("/api/sources/s1/text")).data).toBe(texts.join(""));
  });

  it.each([
    ["addSource", [{ ...meta, fileType: "pdf" }]], ["addSource", [{ ...meta, title: " " }]], ["addSource", [{ ...meta, id: "../x" }]], ["addSource", [{ ...meta, parts: 0 }]],
    ["addSourceText", ["x", 8, "글자"]], ["addSourceText", ["x", 0, ""]], ["addSourceText", ["x", 0, "a".repeat(40_001)]], ["addSourceText", ["../x", 0, "글자"]],
  ])("%s: 잘못된 값 → 400", async (name, args) => {
    const { c } = await signedIn();
    expect((await c.call(`/api/rpc/${name}`, args)).status).toBe(400);
  });
});

describe("정적 화면", () => {
  it("상세 주소는 껍데기를 주고, 예전 항목 주소는 옮기고, 없는 주소는 404", async () => {
    const c = client(server.origin);
    const shell = await c.call("/wiki/_");
    for (const path of ["/wiki/expense-report", "/wiki/expense-report.txt", "/wiki/expense-report/__next._tree.txt", "/questions/q1"]) {
      expect((await c.call(path)).status, path).toBe(200);
    }
    expect((await c.call("/wiki/expense-report")).data).toBe(shell.data);
    expect((await c.call("/wiki/cautions")).data).not.toBe(shell.data);
    const moved = await c.call("/items/i1");
    expect([moved.status, moved.headers.get("location")]).toEqual([302, "/tasks?item=i1"]);
    expect((await c.call("/no-such-page")).status).toBe(404);
    expect((await c.call("/wiki/a/b")).status).toBe(404);
  });
});
