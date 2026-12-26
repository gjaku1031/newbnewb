import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getPlatformProxy } from "wrangler";
import { connect, type Db } from "@/worker/db/client";
import type { Role } from "@/lib/role";
import type { Env } from "@/worker/env";
import { holdStatements } from "./d1";
import { seedDemo } from "./seed";

/** 이 번호부터 비어 있는 포트 — 다른 작업 폴더에서 같은 시험이 돌고 있으면 그쪽 서버에 요청을 보내게 된다 */
async function freePort(from: number): Promise<number> {
  const free = await new Promise<boolean>((done) => {
    const probe = createServer();
    probe.once("error", () => done(false));
    probe.listen(from, "127.0.0.1", () => probe.close(() => done(true)));
  });
  return free ? from : freePort(from + 20);
}

/**
 * 이 state로 wrangler dev를 띄우고 요청을 받을 때까지 기다린다.
 * 비어 있던 포트를 그사이 다른 시험이 먼저 열면 우리 것은 죽는데, 그쪽 서버도 401을 주므로 답이 온다고 우리 서버인 것은 아니다.
 * 그래서 우리 프로세스가 "Ready"라고 했는지까지 보고, 포트를 빼앗겼으면 다음 포트로 다시 띄운다.
 */
async function launch(port: number, state: string, args: string[]) {
  const origin = `http://localhost:${port}`;
  const child = spawn("npx", ["wrangler", "dev", "--local", "--port", String(port), "--var", `APP_ORIGIN:${origin}`, "--infer-origin-from-routes=false", "--persist-to", state, ...args], {
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
    env: { ...process.env, CI: "1" },
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const kill = () => {
    try {
      process.kill(-child.pid!, "SIGTERM");
    } catch {}
  };
  const stop = () => {
    kill();
    rmSync(state, { recursive: true, force: true });
  };
  for (let i = 0; ; i++) {
    if (log.includes("Address already in use")) {
      kill();
      return launch(await freePort(port + 20), state, args);
    }
    if (log.includes("Ready on") && (await fetch(`${origin}/api/workspace`).then((r) => r.status === 401, () => false))) break;
    if (i > 120) {
      stop();
      throw new Error(`Worker가 뜨지 않았어요\n${log}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return { child, origin, log: () => log, stop };
}

/** 빈 D1과 함께 진짜 Worker를 로컬 workerd로 띄운다 (wrangler dev). 화면 파일(out/)은 먼저 빌드돼 있어야 한다. seed: 목데이터를 몇 벌 넣을지 (0 = 빈 DB), prepare: 그 뒤 더 넣을 것 */
export async function startServer(preferredPort: number, { seed = 0, prepare, args = [] }: { seed?: number; prepare?: (db: Db) => Promise<void>; args?: string[] } = {}) {
  const state = mkdtempSync(join(tmpdir(), "newb-cf-"));
  const wrangler = (...args: string[]) =>
    execFileSync("npx", ["wrangler", ...args, "--persist-to", state], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "1" } });
  const sql = (command: string) => wrangler("d1", "execute", "newb", "--local", "--command", command);
  wrangler("d1", "migrations", "apply", "newb", "--local");
  if (seed > 0) {
    const { env, dispose } = await getPlatformProxy<Env>({ remoteBindings: false, persist: { path: join(state, "v3") } });
    const db = connect(holdStatements(env.DB));
    await seedDemo(db, seed);
    await prepare?.(db);
    await dispose();
  }

  const { child, origin, log, stop } = await launch(await freePort(preferredPort), state, args);
  return {
    origin,
    state,
    pid: child.pid!,
    stop,
    sql,
    log,
    invite(role: Role = "owner") {
      const token = randomBytes(32).toString("base64url");
      const hash = createHash("sha256").update(token).digest("hex");
      sql(`insert into auth_invites (token_hash, role, expires_at) values ('${hash}', '${role}', strftime('%Y-%m-%d %H:%M:%f', 'now', '+30 minutes'))`);
      return token;
    },
  };
}

export type Server = Awaited<ReturnType<typeof startServer>>;

/**
 * 연결을 매번 새로 연다. invite()처럼 동기로 도는 명령이 이 프로세스를 10초 넘게 세우면(서버가 바쁠 때),
 * 그사이 서버가 닫은 연결을 모르고 다시 써서 "other side closed"로 실패한다.
 */
export const FRESH = { Connection: "close" };

/** 브라우저처럼 쿠키와 Origin을 보내는 클라이언트 */
export function client(origin: string) {
  let cookie = "";
  return {
    get cookie() {
      return cookie;
    },
    async call(path: string, body?: unknown, headers: Record<string, string> = {}) {
      const res = await fetch(`${origin}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { ...FRESH, ...(body === undefined ? {} : { "Content-Type": "application/json", Origin: origin }), ...(cookie ? { Cookie: cookie } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "manual",
      });
      const set = res.headers.get("set-cookie");
      if (set) cookie = /Max-Age=0/.test(set) ? "" : set.split(";")[0];
      const text = await res.text();
      let data: unknown = text;
      try {
        data = JSON.parse(text);
      } catch {}
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { status: res.status, headers: res.headers, data: data as any };
    },
  };
}
