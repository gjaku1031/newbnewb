import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { cpSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { afterAll, it } from "vitest";
import { softAuthenticator } from "./authenticator";
import { migrate } from "./d1";
import type { D1Database } from "@cloudflare/workers-types";

/**
 * 로그인 CPU 재기 (시험이 아니라 측정): npm run measure:cf:login   (Linux 전용, 화면 빌드는 필요 없음)
 *
 * 배포할 때와 같은 번들을 workerd로 새로 띄우고 → 로그인 시작 → 로그인 마침을 보낸다. 이것을 ROUNDS번 되풀이한다 (새로 뜬 직후).
 * 이어서 같은 workerd에서 되풀이해 평소 값을 잰다.
 *
 * 값은 workerd의 모든 스레드가 쓴 CPU 시간(/proc/…/schedstat, cpu.measure.ts와 같은 방법)이다. 로컬 실행기와 D1의 SQLite 몫이 섞여 있어
 * 실제 Worker CPU보다 크다 — "빈 요청"이 실행기 몫의 어림이다. 절댓값보다 같은 방법으로 잰 앞뒤 차이를 본다.
 *
 * BUNDLES="이전=/…/index.js,지금=/…/index.js" 를 주면 미리 만든 번들들(wrangler deploy --dry-run --outdir)을 번갈아 재 비교한다.
 * PROFILE_DIR을 주면 새로 뜬 직후 로그인 마침의 V8 프로파일(.cpuprofile)도 남긴다 — 어디에 쓰는지 보는 용도 (벽시계라 바쁜 기계에서는 부풀려진다).
 */
const ROUNDS = Number(process.env.ROUNDS ?? 15);
const ORIGIN = "http://localhost:8787";
const work = mkdtempSync(join(tmpdir(), "newb-login-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

const pct = (list: number[], p: number) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))];

function options(script: string, persist: string, inspectorPort?: number) {
  return convertV4MiniflareOptions({
    modules: [{ type: "ESModule" as const, path: "index.js", contents: script }],
    name: "newb", compatibilityDate: "2026-12-01", compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
    bindings: { APP_ORIGIN: ORIGIN }, d1Databases: { DB: "newb" }, resourcePersistencePath: persist, inspectorPort,
  });
}

function workerdOf(state: string) {
  for (const pid of readdirSync("/proc").filter((p) => /^\d+$/.test(p))) {
    try {
      if (!readFileSync(`/proc/${pid}/comm`, "utf8").startsWith("workerd")) continue;
      if (readdirSync(`/proc/${pid}/fd`).some((fd) => readlinkSync(`/proc/${pid}/fd/${fd}`).startsWith(state))) return pid;
    } catch {}
  }
  throw new Error("workerd를 찾지 못했어요");
}
const cpuMs = (pid: string) =>
  readdirSync(`/proc/${pid}/task`).reduce((sum, t) => {
    try {
      return sum + Number(readFileSync(`/proc/${pid}/task/${t}/schedstat`, "utf8").split(" ")[0]);
    } catch {
      return sum;
    }
  }, 0) / 1e6;

async function inspector(port: number) {
  const targets = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { id: string; webSocketDebuggerUrl: string }[];
  const target = targets.find((t) => /newb/.test(t.id) || /newb/.test(t.webSocketDebuggerUrl))!;
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0;
  const waiting = new Map<number, (v: unknown) => void>();
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(String(m.data));
    if (d.id) waiting.get(d.id)?.(d.result);
  });
  const send = <T>(method: string, params = {}) => new Promise<T>((r) => (waiting.set(++id, r as (v: unknown) => void), ws.send(JSON.stringify({ id, method, params }))));
  await send("Profiler.enable");
  await send("Profiler.setSamplingInterval", { interval: 50 });
  return {
    close: () => ws.close(),
    async profile<T>(fn: () => Promise<T>) {
      await send("Profiler.start");
      const value = await fn();
      const { profile } = await send<{ profile: unknown }>("Profiler.stop");
      return { value, profile };
    },
  };
}

function bundles(): [name: string, script: string][] {
  if (process.env.BUNDLES) return process.env.BUNDLES.split(",").map((b) => [b.split("=")[0], readFileSync(b.split("=")[1], "utf8")]);
  execFileSync("npx", ["wrangler", "deploy", "--dry-run", "--outdir", join(work, "bundle")], { stdio: "ignore", env: { ...process.env, CI: "1" } });
  return [["지금", readFileSync(join(work, "bundle/index.js"), "utf8")]];
}

const caller = (mf: Miniflare) => async (path: string, body: unknown) =>
  (await (await mf.dispatchFetch(`${ORIGIN}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: JSON.stringify(body) })).json()) as {
    ok: boolean;
    data: { challengeId: string; options: { challenge: string } };
  };

it("로그인 CPU", { timeout: 1_800_000 }, async () => {
  const list = bundles();

  // Passkey 하나가 등록된 D1을 한 번 만들어 두고, 매번 복사해 쓴다
  const device = softAuthenticator(ORIGIN);
  const base = join(work, "base");
  const setup = new Miniflare(options(list[0][1], base));
  const d1 = (await setup.getD1Database("DB")) as unknown as D1Database;
  await migrate(d1);
  const invite = randomBytes(32).toString("base64url");
  await d1.prepare("insert into auth_invites (token_hash, expires_at) values (?, '2099-01-01 00:00:00.000')").bind(createHash("sha256").update(invite).digest("hex")).run();
  const post = caller(setup);
  const reg = await post("/api/auth/register/start", { invite });
  const done = await post("/api/auth/register/finish", { challengeId: reg.data.challengeId, response: device.register(reg.data.options.challenge), invite });
  if (!done.ok) throw new Error("등록 실패");
  await setup.dispose();

  const result: Record<string, number[]> = {};

  /** 새 workerd 하나. inspect면 프로파일만 남기고 값은 재지 않는다 */
  async function fresh(name: string, script: string, round: number, steady: boolean, inspect: boolean) {
    const persist = join(work, "run");
    cpSync(base, persist, { recursive: true });
    const mf = new Miniflare(options(script, persist, inspect ? 9400 : undefined));
    await mf.ready;
    await (await mf.getD1Database("DB")).prepare("select 1").all(); // D1 쪽이 뜨는 값은 빼려고 먼저 깨운다
    const post = caller(mf);
    const dev = inspect ? await inspector(9400) : undefined;
    const pid = workerdOf(persist);
    const timed = async <T>(label: string, fn: () => Promise<T>) => {
      const before = cpuMs(pid);
      const value = await fn();
      if (!inspect) (result[`${label} | ${name}`] ??= []).push(cpuMs(pid) - before);
      return value;
    };
    const login = async (label: string) => {
      const s = await timed(`${label} | 시작`, () => post("/api/auth/login/start", {}));
      const body = { challengeId: s.data.challengeId, response: device.login(s.data.options.challenge) };
      const finish = () => post("/api/auth/login/finish", body);
      if (dev) {
        const { value, profile } = await dev.profile(finish);
        writeFileSync(join(process.env.PROFILE_DIR!, `finish-${name}-${round}.cpuprofile`), JSON.stringify(profile));
        if (!value.ok) throw new Error("로그인 실패");
      } else if (!(await timed(`${label} | 마침`, finish)).ok) throw new Error("로그인 실패");
    };
    await login("새로 뜬 직후");
    if (steady) {
      for (let i = 0; i < 30; i++) await login("버림");
      for (let i = 0; i < 60; i++) {
        await login("평소");
        await timed("평소 | 빈 요청", async () => (await mf.dispatchFetch(`${ORIGIN}/items/x`, { redirect: "manual" })).arrayBuffer());
      }
    }
    dev?.close();
    await mf.dispose();
    rmSync(persist, { recursive: true, force: true });
  }

  for (let round = 0; round < ROUNDS; round++)
    for (const [name, script] of list) {
      await fresh(name, script, round, round === ROUNDS - 1, false);
      if (process.env.PROFILE_DIR && round < 8) await fresh(name, script, round, false, true);
    }
  console.table(
    Object.entries(result)
      .filter(([k]) => !k.includes("버림"))
      .sort(([a], [b]) => a.localeCompare(b, "ko"))
      .map(([k, v]) => ({ 요청: k, 횟수: v.length, 최소: +pct(v, 0).toFixed(1), 중앙: +pct(v, 0.5).toFixed(1), 최대: +pct(v, 1).toFixed(1) })),
  );
});
