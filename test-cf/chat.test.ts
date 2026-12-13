import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CHAT_LIMITS, ChatError, readAnswer, toSend, type ChatTurn } from "@/lib/chat";
import type { Role } from "@/lib/role";
import { softAuthenticator } from "./authenticator";
import { fakeAnthropic } from "./fake/anthropic";
import { client, startServer, type Server } from "./server";

/** 말풍선 챗봇: 무엇이 Claude에게 가는지, 한도, 오류를 알리는 말 */

const KEY = "sk-ant-fake-key-for-tests";
let claude: Awaited<ReturnType<typeof fakeAnthropic>>;
let server: Server;
let owner: ReturnType<typeof client>;
let study: ReturnType<typeof client>;

async function signIn(role: Role, to = server) {
  const c = client(to.origin);
  const device = softAuthenticator(to.origin);
  const invite = to.invite(role);
  const { challengeId, options } = (await c.call("/api/auth/register/start", { invite })).data.data;
  expect((await c.call("/api/auth/register/finish", { challengeId, response: device.register(options.challenge), invite })).data.ok).toBe(true);
  return c;
}
const user = (text: string): ChatTurn => ({ role: "user", text });
const bot = (text: string): ChatTurn => ({ role: "assistant", text });
const ask = (c: typeof owner, ...messages: ChatTurn[]) => c.call("/api/chat", { messages });
async function read(sse: string) {
  let text = "";
  const end = await readAnswer(new Response(sse).body!, (t) => (text += t));
  return { text, end };
}

beforeAll(async () => {
  claude = await fakeAnthropic();
  server = await startServer(8851, { seed: 1, args: claude.vars(KEY) });
  owner = await signIn("owner");
  study = await signIn("study");
});
afterAll(() => {
  server?.stop();
  claude?.stop();
});
beforeEach(() => {
  claude.set({ answer: "안녕하세요." });
  claude.calls.length = 0;
});

describe("묻고 답하기", () => {
  it("주인과 공부하는 사람 모두 답을 받는다. 답은 저장되지 않게 온다", async () => {
    for (const c of [owner, study]) {
      const res = await ask(c, user("안녕"));
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toContain("no-store");
      expect(await read(res.data)).toEqual({ text: "안녕하세요.", end: "done" });
    }
  });

  it("Claude에게는 창에 적은 대화와 안내문만 간다 (목데이터의 메모·위키는 없다)", async () => {
    await ask(owner, user("법인카드가 뭐야?"), bot("회사 카드예요."), user("고마워"));
    const [{ body, headers, url }] = claude.calls;
    expect(url).toMatch(/^\/v1\/messages(\?beta=true)?$/);
    expect(headers.authorization).toBe(`Bearer ${KEY}`);
    expect(headers["anthropic-beta"]).toContain("server-side-fallback-2026-07-01");
    expect(body.messages).toEqual([
      { role: "user", content: "법인카드가 뭐야?" },
      { role: "assistant", content: "회사 카드예요." },
      { role: "user", content: "고마워" },
    ]);
    expect(body).toMatchObject({ model: "claude-opus-5-5", max_tokens: CHAT_LIMITS.answerTokens, output_config: { effort: "low" }, fallbacks: "default", stream: true });
    expect(Object.keys(body).sort()).toEqual(["cache_control", "fallbacks", "max_tokens", "messages", "model", "output_config", "stream", "system"]);
    for (const word of ["한빛물산", "주간 업무 보고", "비공개"]) expect(JSON.stringify(body)).not.toContain(word);
  });

  it("받기를 그만두면 Claude 쪽 연결도 끊긴다 (안 보는 답에 돈을 쓰지 않는다)", async () => {
    claude.set({ answer: "가".repeat(4000), every: 20 });
    const stop = new AbortController();
    const res = await fetch(`${server.origin}/api/chat`, { method: "POST", headers: { Cookie: owner.cookie, Origin: server.origin, "Content-Type": "application/json" }, body: JSON.stringify({ messages: [user("길게")] }), signal: stop.signal });
    await res.body!.getReader().read();
    stop.abort();
    await expect.poll(() => claude.calls[0].closedEarly, { timeout: 10_000 }).toBe(true);
  });
});

describe("막는 것", () => {
  it("로그인 전에는 401이고, 다른 사이트에서 온 요청은 403이다", async () => {
    expect((await ask(client(server.origin), user("안녕"))).status).toBe(401);
    expect((await owner.call("/api/chat", { messages: [user("안녕")] }, { Origin: "https://evil.example" })).status).toBe(403);
    expect(claude.calls).toHaveLength(0);
  });

  it("너무 길거나 모양이 다른 대화는 Claude에게 보내지 않는다", async () => {
    const long = "가".repeat(CHAT_LIMITS.question + 1);
    const many = Array.from({ length: CHAT_LIMITS.turns + 1 }, (_, i) => (i % 2 ? bot("답") : user("질문")));
    for (const messages of [[], [user(" ")], [user(long)], [bot("답")], [user("a"), user("b")], [user("a"), bot("b")], many, [user("a"), bot("가".repeat(CHAT_LIMITS.conversation)), user("b")], [{ ...user("a"), system: "x" }], [{ role: "system", text: "a" }]])
      expect((await owner.call("/api/chat", { messages })).status, JSON.stringify(messages).slice(0, 60)).toBe(400);
    expect((await owner.call("/api/chat", { messages: [user("a")], model: "다른-모델" })).status).toBe(400);
    expect(claude.calls).toHaveLength(0);
  });

  it("하루 횟수를 넘으면 막고, 사람마다 따로 세고, 다음 날 다시 된다", async () => {
    const fill = (role: Role, n: number, day: string) =>
      server.sql(`delete from scheduled_runs; insert into scheduled_runs (job, run_date) with recursive t(i) as (select 1 union all select i + 1 from t where i < ${n}) select 'chat.${role}.' || i, ${day} from t`);
    fill("owner", CHAT_LIMITS.perDay - 1, "date('now', '+9 hours')");
    // 한 번 남았을 때 동시에 물어도 하나만 된다
    const both = await Promise.all([ask(owner, user("하나")), ask(owner, user("둘"))]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 429]);
    expect(both.find((r) => r.status === 429)!.data.error).toContain("50번");
    expect((await ask(study, user("나는?"))).status).toBe(200);
    expect(claude.calls).toHaveLength(2);

    fill("owner", CHAT_LIMITS.perDay, "date('now', '+9 hours', '-1 day')");
    expect((await ask(owner, user("새날"))).status).toBe(200);
    expect(server.sql("select 'n=' || count(*) n from scheduled_runs")).toContain("n=1");
  });
});

describe("오류를 쉬운 말로", () => {
  it.each([
    [{ status: 402, type: "billing_error" }, "크레딧을 다 썼어요"],
    [{ status: 429, type: "rate_limit_error", code: "enforced_spend_limit_reached" }, "크레딧을 다 썼어요"],
    [{ status: 400, type: "invalid_request_error" }, "사용 한도를 다 썼을 수 있어요"],
    [{ status: 429, type: "rate_limit_error" }, "너무 많이 물었어요"],
    [{ status: 401, type: "authentication_error" }, "키가 맞지 않거나"],
    [{ status: 529, type: "overloaded_error" }, "붐벼요"],
  ])("%o", async (mode, words) => {
    claude.set(mode);
    const res = await ask(owner, user("비밀 질문"));
    expect(res.status).toBe(503);
    expect(res.data.error).toContain(words);
  });

  it("서버 기록에 질문, 오류 글, 키가 남지 않는다", () => {
    expect(server.log()).toContain("[chat] Claude API 오류 402");
    for (const secret of ["비밀 질문", "비밀 내용", KEY]) expect(server.log().replace(/^.*ANTHROPIC_API_KEY.*$/gm, "")).not.toContain(secret);
  });

  it("키가 없으면 그렇다고 알린다", async () => {
    const bare = await startServer(8861, { args: ["--var", "ANTHROPIC_API_KEY:"] });
    try {
      const res = await ask(await signIn("owner", bare), user("안녕"));
      expect([res.status, res.data.error]).toEqual([503, "아직 Claude API 키를 넣지 않아 답할 수 없어요."]);
    } finally {
      bare.stop();
    }
  });
});

describe("답 읽기", () => {
  const sse = (...events: object[]) => events.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join("");
  const text = (t: string) => ({ type: "content_block_delta", delta: { type: "text_delta", text: t } });
  const end = (stop_reason: string) => [{ type: "message_delta", delta: { stop_reason } }, { type: "message_stop" }];

  it("거절과 길이 한도를 가린다", async () => {
    expect(await read(sse(text("가"), ...end("refusal")))).toEqual({ text: "가", end: "refused" });
    expect(await read(sse(text("가"), ...end("max_tokens")))).toEqual({ text: "가", end: "cut" });
  });
  it("한글이 조각 가운데서 잘려 와도 깨지지 않는다", async () => {
    const bytes = new TextEncoder().encode(sse(text("가나다"), ...end("end_turn")));
    let got = "";
    await readAnswer(new ReadableStream({ start: (c) => (bytes.forEach((b) => c.enqueue(new Uint8Array([b]))), c.close()) }), (t) => (got += t));
    expect(got).toBe("가나다");
  });
  it("끝나지 않고 끊기면 오류다", async () => {
    await expect(read(sse(text("가")))).rejects.toThrow(ChatError);
    await expect(read(sse(text("가"), { type: "error", error: { type: "overloaded_error" } }))).rejects.toThrow("붐벼서");
  });
});

describe("보낼 대화 고르기", () => {
  it("답을 못 받은 질문은 빼고 보낸다", () => {
    expect(toSend([user("1"), user("2"), bot("답2"), user("3")])).toEqual({ turns: [user("2"), bot("답2"), user("3")], dropped: false });
  });
  it("길면 오래된 것부터 빼고 그렇다고 알린다", () => {
    const old = [user("오래된"), bot("가".repeat(15_000))];
    const recent = [user("최근"), bot("나".repeat(6_000))];
    expect(toSend([...old, ...recent, user("질문")])).toEqual({ turns: [...recent, user("질문")], dropped: true });
  });
});
