import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/lib/role";
import { softAuthenticator } from "./authenticator";
import { client, startServer, type Server } from "./server";

/** 실행기 주소의 문지기: 토큰은 이 길에서만, 로그인 쿠키는 이 길에서 안 통한다 */

const TOKEN = randomBytes(32).toString("base64url");
const CLAIM = { kinds: { "newb.memo": 240 }, state: "ok", loginExpiresAt: null };
let server: Server;
beforeAll(async () => void (server = await startServer(8831, { seed: 1, args: ["--var", `RUNNER_TOKEN:${TOKEN}`] })));
afterAll(() => server?.stop());

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
async function signIn(role: Role) {
  const c = client(server.origin);
  const device = softAuthenticator(server.origin);
  const invite = server.invite(role);
  const { challengeId, options } = (await c.call("/api/auth/register/start", { invite })).data.data;
  expect((await c.call("/api/auth/register/finish", { challengeId, response: device.register(options.challenge), invite })).data.ok).toBe(true);
  return c;
}

describe("실행기 토큰", () => {
  it("없거나 틀리면 401", async () => {
    const c = client(server.origin);
    const tries: Record<string, string>[] = [{}, bearer("x"), bearer(`${TOKEN}x`), bearer(TOKEN.slice(1)), { Authorization: TOKEN }, { Authorization: `Basic ${TOKEN}` }, bearer("undefined")];
    for (const path of ["claim", "jobs/j1", "없음"]) for (const h of tries) expect((await c.call(`/api/runner/${path}`, CLAIM, h)).status, `${path} ${JSON.stringify(Object.keys(h))}`).toBe(401);
  });

  it("로그인 쿠키로는 주인도 실행기 주소를 못 쓴다", async () => {
    for (const role of ["owner", "study"] as const) {
      const c = await signIn(role);
      expect((await c.call("/api/runner/claim", CLAIM)).status).toBe(401);
      expect((await c.call("/api/runner/claim")).status).toBe(401);
      // 쿠키 값을 토큰 자리에 넣어도
      expect((await c.call("/api/runner/claim", CLAIM, bearer(c.cookie.split("=")[1]))).status).toBe(401);
    }
  });

  it("실행기 토큰으로는 다른 주소를 하나도 못 쓴다", async () => {
    const c = client(server.origin);
    for (const path of ["workspace", "work", "settings", "wiki/corporate-card/revisions", "study/overview", "auth/me", "runner/../workspace"]) {
      const res = await c.call(`/api/${path}`, undefined, bearer(TOKEN));
      expect(res.status, path).toBe(401);
      expect(JSON.stringify(res.data)).not.toContain("법인카드");
    }
    for (const path of ["rpc/addMemo", "rpc/saveItem", "study/memos"]) expect((await c.call(`/api/${path}`, [], bearer(TOKEN))).status, path).toBe(401);
    // 쿠키 자리에 넣어도
    expect((await c.call("/api/workspace", undefined, { Cookie: `newb_session=${TOKEN}` })).status).toBe(401);
  });

  it("맞으면 할 일을 주고, 없으면 204. 모양이 틀린 요청은 400", async () => {
    const c = client(server.origin);
    const call = (path: string, body: unknown) => c.call(`/api/runner/${path}`, body, bearer(TOKEN));
    expect((await call("claim", CLAIM)).status).toBe(204);
    for (const bad of [null, [], {}, { ...CLAIM, state: "off" }, { ...CLAIM, kinds: { "newb.memo": 1e9 } }, { ...CLAIM, loginExpiresAt: "x" }]) expect((await call("claim", bad)).status).toBe(400);
    const claim = crypto.randomUUID();
    for (const bad of [{}, { claim }, { claim: "x", result: 1 }, { claim, error: "무엇" }, { claim, release: false }, { claim, result: 1, error: "crash" }]) expect((await call("jobs/j1", bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await call("jobs/j1", { claim, result: 1 })).status).toBe(409);
    expect((await call("jobs/j1", { claim, result: "x".repeat(2_000_001) })).status).toBe(413);
    expect((await call("없음", {})).status).toBe(404);
    expect((await c.call("/api/runner/claim", undefined, bearer(TOKEN))).status).toBe(404);
  });

  it("메모를 저장하면 실행기가 가져갈 수 있고, study는 메모를 맡길 수 없다", async () => {
    const study = await signIn("study");
    expect((await study.call("/api/rpc/addMemo", [{ id: "ms", text: "x" }])).status).toBe(403);
    const owner = await signIn("owner");
    expect((await owner.call("/api/rpc/addMemo", [{ id: "m-http", text: "낼 회의" }])).status).toBe(200);
    expect((await owner.call("/api/work")).data).toContain("m-http");
    const job = await client(server.origin).call("/api/runner/claim", CLAIM, bearer(TOKEN));
    expect(job.data).toMatchObject({ kind: "newb.memo", input: { text: "낼 회의" } });
    expect((await owner.call("/api/rpc/deleteMemo", ["m-http"])).status).toBe(200);
    const late = await client(server.origin).call(`/api/runner/jobs/${job.data.id}`, { claim: job.data.claim, result: {} }, bearer(TOKEN));
    expect(late.status).toBe(409);
    expect((await owner.call("/api/workspace")).data.runner).toEqual({ state: "ok", loginExpiresAt: null });
  });
});

it("토큰을 넣지 않은 서버에서는 아무도 실행기 주소를 쓸 수 없다", async () => {
  const bare = await startServer(8835);
  try {
    for (const h of [{}, bearer(""), bearer("undefined"), bearer(TOKEN)]) expect((await client(bare.origin).call("/api/runner/claim", CLAIM, h as Record<string, string>)).status).toBe(401);
  } finally {
    bare.stop();
  }
});
