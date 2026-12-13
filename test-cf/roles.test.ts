import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/lib/role";
import { AUTH_PATHS } from "@/worker/authRoutes";
import { ROUTES } from "@/worker/routes";
import { RPC_NAMES } from "@/worker/rpc";
import { softAuthenticator } from "./authenticator";
import { client, FRESH, startServer, type Server } from "./server";

/** 로그인 권한: study로 로그인한 사람은 공부 모듈 말고는 어떤 요청으로도 newb 데이터에 닿지 못한다 */

let server: Server;
beforeAll(async () => void (server = await startServer(8797, { seed: 1 })));
afterAll(() => server?.stop());

/** 목데이터에 있는 글자 — study에게 간 응답에는 하나도 없어야 한다 */
const PERSONAL = ["법인카드", "한빛물산", "주간 업무 보고", "비공개"];
const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

type Client = ReturnType<typeof client>;

async function signIn(role: Role, { c = client(server.origin), invite = server.invite(role), extra = {} }: { c?: Client; invite?: string; extra?: object } = {}) {
  const device = softAuthenticator(server.origin);
  const started = await c.call("/api/auth/register/start", { invite, ...extra });
  const { challengeId, options } = started.data.data;
  const done = await c.call("/api/auth/register/finish", { challengeId, response: { ...device.register(options.challenge), ...extra }, invite, ...extra });
  expect(done.data).toEqual({ ok: true, data: null });
  return { c, device, options };
}

const send = (c: Client, method: string, path: string, body = "[]") =>
  fetch(`${server.origin}/api/${path}`, {
    method,
    headers: { ...FRESH, Cookie: c.cookie, Origin: server.origin, "Content-Type": "application/json" },
    body: method === "GET" || method === "HEAD" ? undefined : body,
    redirect: "manual",
  }).then(async (res) => ({ status: res.status, text: await res.text() }));

/** 표마다 줄 수. wrangler 출력에는 걸린 시간도 섞여 있어 결과 줄만 꺼낸다 */
function counts(): Record<string, number> {
  const out = server.sql("select (select count(*) from items) i, (select count(*) from passkeys) p, (select count(*) from tags) t");
  const row = JSON.parse(out.slice(out.indexOf("[\n")))[0].results[0];
  expect(row.i).toBeGreaterThan(0);
  return row;
}

const me = async (c: Client) => (await c.call("/api/auth/me")).data.user?.role;

/** study에게 열린 것은 이 넷과 공부 모듈, 말풍선 챗봇(POST)뿐 */
const STUDY_AUTH = ["auth/login/start", "auth/login/finish", "auth/logout"];
const isOpen = (path: string) => path === "auth/me" || path.startsWith("study/") || STUDY_AUTH.includes(path);

/** 예전 서버 주소(src/app/api)와 화면이 부르는 이름(src/lib/api.ts)까지 — 아직 안 옮긴 것도 나중에 샐 수 없게 */
function allPaths() {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
  const old = files("src/app/api").filter((f) => f.endsWith("route.ts")).map((f) => f.slice("src/app/api/".length, -"/route.ts".length).replace(/\[[^\]]+\]/g, "x"));
  const names = [...readFileSync("src/lib/api.ts", "utf8").matchAll(/rpc<.*>\("(\w+)"\)/g)].map((m) => m[1]);
  expect(names.length).toBeGreaterThan(20);
  return [
    ...new Set([
      ...ROUTES.map((r) => r.path.replace(/:\w+/g, "corporate-card").replace(/\*$/, "x")),
      ...AUTH_PATHS.map((p) => `auth/${p}`),
      ...[...RPC_NAMES, ...names].map((n) => `rpc/${n}`),
      ...old, "", "study", "Study/x", "study/../workspace", "study/%2e%2e/workspace", "study%2f../workspace", "/workspace", "workspace/", "workspace?x=study/", "%77orkspace", "oauth/authorize", "oauth/decide", "없는주소",
    ]),
  ];
}

describe("study", () => {
  it("권한 표에서 study에게 열린 주소는 자기 확인과 공부 모듈, 말풍선 챗봇뿐이다", () => {
    expect(ROUTES.filter((r) => r.roles?.includes("study")).map((r) => r.path)).toEqual(["auth/me", "study/*", "chat"]);
  });

  it("모든 API 주소를 모든 방법으로 불러도 막히고, 응답에 newb 데이터가 없다", async () => {
    const { c } = await signIn("study");
    expect(await me(c)).toBe("study");
    const before = counts();
    let blocked = 0;
    for (const path of allPaths()) {
      // 로그아웃은 세션을 끝내므로 따로 본다
      if (path === "auth/logout") continue;
      for (const method of METHODS) {
        const res = await send(c, method, path);
        for (const word of PERSONAL) expect(res.text, `${method} ${path}`).not.toContain(word);
        // 주소의 ..은 보내기 전에 풀린다 (study/../workspace → workspace)
        const real = new URL(`http://x/api/${path}`).pathname.slice("/api/".length);
        if (isOpen(real)) {
          if (real.startsWith("study/")) expect(res.status, `${method} ${path}`).toBe(404);
          if (real === "auth/me") expect(res.status).toBe(method === "GET" ? 200 : 403);
        } else if (real === "chat" && method === "POST") {
          // 빈 질문이라 Claude를 부르기 전에 막힌다
          expect(res.status).toBe(400);
        } else {
          expect(res.status, `${method} ${path}`).toBe(403);
          blocked++;
        }
      }
    }
    expect(blocked).toBeGreaterThan(250);
    expect(counts()).toEqual(before);
    expect(await me(c)).toBe("study");
    await c.call("/api/auth/logout", {});
    expect((await c.call("/api/auth/me")).status).toBe(401);
  });

  it("로그아웃했다가 다시 로그인해도 study다", async () => {
    const { c, device } = await signIn("study");
    await c.call("/api/auth/logout", {});
    const { challengeId, options } = (await c.call("/api/auth/login/start", {})).data.data;
    await c.call("/api/auth/login/finish", { challengeId, response: device.login(options.challenge), role: "owner" });
    expect(await me(c)).toBe("study");
    expect((await c.call("/api/workspace")).status).toBe(403);
  });

  it("등록하는 쪽이 권한을 보내도 초대의 권한 그대로다", async () => {
    const { c } = await signIn("study", { extra: { role: "owner", ownerSignedIn: true, signedIn: true } });
    expect(await me(c)).toBe("study");
  });

  it("Passkey를 더 만들 수 없다 — 초대가 없어도, 주인 초대를 주워도 (로그인한 채로는)", async () => {
    const { c } = await signIn("study");
    for (const body of [{}, { invite: server.invite("owner") }]) expect((await c.call("/api/auth/register/start", body)).status).toBe(403);
  });
});

describe("초대와 권한", () => {
  it("주인이 로그인한 브라우저에서 공부용 초대로 등록해도 study가 된다", async () => {
    const { c } = await signIn("owner");
    await signIn("study", { c });
    expect(await me(c)).toBe("study");
    expect((await c.call("/api/workspace")).status).toBe(403);
  });

  it("공부용 Passkey는 주인 것과 사용자 핸들이 달라 덮어쓰지 않고, 주인의 Passkey id도 알려 주지 않는다", async () => {
    const owner = await signIn("owner");
    const study = await signIn("study");
    expect(study.options.user.id).not.toBe(owner.options.user.id);
    expect(JSON.stringify(study.options)).not.toContain(owner.device.id);
  });

  it("모르는 권한이면 로그인하지 않은 것으로 본다", async () => {
    const { c, device } = await signIn("study");
    server.sql(`update passkeys set role = 'admin' where id = '${device.id}'`);
    expect((await c.call("/api/auth/me")).status).toBe(401);
    expect((await c.call("/api/workspace")).status).toBe(401);
  });
});

describe("owner와 로그인 전", () => {
  it("주인은 그대로 모두 쓰고, 초대 없이 기기를 더하면 owner다. 설정에서 공부용 Passkey를 가려 볼 수 있다", async () => {
    const { c } = await signIn("owner");
    expect(await me(c)).toBe("owner");
    expect((await c.call("/api/workspace")).data.wiki.pages.length).toBeGreaterThan(0);
    const second = softAuthenticator(server.origin);
    const { challengeId, options } = (await c.call("/api/auth/register/start", {})).data.data;
    expect((await c.call("/api/auth/register/finish", { challengeId, response: second.register(options.challenge) })).data.ok).toBe(true);
    const { passkeys } = (await c.call("/api/settings")).data as { passkeys: { id: string; role: Role }[] };
    expect(passkeys.find((p) => p.id === second.id)?.role).toBe("owner");
    expect(passkeys.some((p) => p.role === "study")).toBe(true);
    // 공부 모듈 주소는 처리기까지 간다 (권한에서 막히면 403, 처리기에 없는 주소라 404)
    expect((await c.call("/api/study/x")).status).toBe(404);
  });

  it("로그인 전에는 모든 주소가 401 (로그인·등록 주소 빼고)", async () => {
    const nobody = client(server.origin);
    for (const path of allPaths()) {
      const real = new URL(`http://x/api/${path}`).pathname.slice("/api/".length);
      for (const method of METHODS) {
        if (method === "POST" && AUTH_PATHS.includes(real.replace(/^auth\//, ""))) continue;
        expect((await send(nobody, method, path)).status, `${method} ${path}`).toBe(401);
      }
    }
  });
});
