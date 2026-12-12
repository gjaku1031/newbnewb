import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { eq } from "drizzle-orm";
import { afterAll, describe, it } from "vitest";
import type { Db } from "@/worker/db/client";
import { wikiPages, wikiRevisions } from "@/worker/db/schema";
import { WORKSPACE_QUERIES } from "@/worker/services/workspace";
import { toPlan } from "@/runner/kinds/newb-memo";
import { softAuthenticator } from "./authenticator";
import { MEMO_ANSWER } from "./fake";
import { client, startServer, type Server } from "./server";

/**
 * 요청별 CPU 재기 (시험이 아니라 측정): npm run cf:build && npm run measure:cf   (Linux 전용)
 *
 * 요청 전후로 workerd 프로세스의 모든 스레드가 쓴 CPU 시간(/proc/…/schedstat) 차이를 본다.
 * 여기에는 실제로는 Worker CPU로 치지 않는 몫이 섞여 있다: 로컬 실행기(정적 화면 요청도 같은 값이 든다), D1의 SQLite 처리.
 * 그래서 "추정"은 정적 화면 값과, 같은 조회를 SQLite만으로 돌린 시간을 뺀 값이다.
 * 실제 Cloudflare와는 CPU 종류·격리 방식이 달라 값이 다르다. 배포한 뒤 다시 재야 한다.
 */
const RUNNER = "measure-runner-token-measure-runner-token";
const servers: Server[] = [];
afterAll(() => servers.forEach((s) => s.stop()));

/** 이 서버의 D1 파일을 열고 있는 workerd (wrangler의 프록시 workerd는 뺀다) */
function workerdOf(state: string) {
  for (const pid of readdirSync("/proc").filter((p) => /^\d+$/.test(p))) {
    try {
      if (!readFileSync(`/proc/${pid}/comm`, "utf8").startsWith("workerd")) continue;
      if (readdirSync(`/proc/${pid}/fd`).some((fd) => readlinkSync(`/proc/${pid}/fd/${fd}`).startsWith(state))) return pid;
    } catch {}
  }
  throw new Error("workerd를 찾지 못했어요");
}

const cpuNs = (pid: string) =>
  readdirSync(`/proc/${pid}/task`).reduce((sum, t) => {
    try {
      return sum + Number(readFileSync(`/proc/${pid}/task/${t}/schedstat`, "utf8").split(" ")[0]);
    } catch {
      return sum;
    }
  }, 0);

/** 작업공간 조회 문장들을 SQLite만으로 돌릴 때 드는 ms (중앙값) */
function sqliteMs(state: string) {
  const dir = join(state, "v3/d1/miniflare-D1DatabaseObject");
  const file = readdirSync(dir).find((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite")!;
  const db = new DatabaseSync(join(dir, file), { readOnly: true });
  const list: number[] = [];
  for (let i = 0; i < 60; i++) {
    const before = process.cpuUsage();
    for (const q of WORKSPACE_QUERIES) db.prepare(q).all();
    const used = process.cpuUsage(before);
    if (i >= 20) list.push((used.user + used.system) / 1000);
  }
  db.close();
  return pct(list, 0.5);
}

const pct = (list: number[], p: number) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))];
const rows: Record<string, string | number>[] = [];

/** 100번 고친 문서 하나 — 이력 전문이 클 때 (모두 반영된 변경이라 작업공간에는 들어가지 않는다) */
const manyRevisions = async (db: Db) => {
  const [page] = await db.select().from(wikiPages).where(eq(wikiPages.slug, "ppt-template-rules"));
  const text = { title: page.title, summary: page.summary, body: page.body };
  const insert = (n: number) =>
    db.insert(wikiRevisions).values({ id: `many-${n}`, slug: page.slug, version: n + 2, at: "2026-12-12 09:00:00", author: "claude", status: "applied", message: `${n}번째`, before: text, after: { ...text, summary: `${n}` }, conflicts: [] });
  await db.batch([insert(0), ...Array.from({ length: 99 }, (_, i) => insert(i + 1))]);
};

describe("요청별 CPU", () => {
  it.each([
    ["목데이터 1벌", 1, 8810],
    ["목데이터 10벌", 10, 8820],
  ])("%s", { timeout: 300_000 }, async (label, seed, port) => {
    const server = await startServer(port, { seed, prepare: manyRevisions, args: ["--var", `RUNNER_TOKEN:${RUNNER}`] });
    servers.push(server);
    const pid = workerdOf(server.state);
    const c = client(server.origin);
    const device = softAuthenticator(server.origin);
    const invite = server.invite();

    const timed = async <T>(fn: () => Promise<T>) => {
      const before = cpuNs(pid);
      const value = await fn();
      return { value, ms: (cpuNs(pid) - before) / 1e6 };
    };
    const N = 100;
    let floor = 0;
    const add = (name: string, list: number[], sqlite?: number, size?: number) => {
      const mid = pct(list, 0.5);
      rows.push({
        데이터: label, 요청: name, "전체 중앙": +mid.toFixed(1), "전체 95%": +pct(list, 0.95).toFixed(1),
        추정: floor ? +Math.max(0, mid - floor - (sqlite ?? 0)).toFixed(1) : "-", "뺀 SQLite": sqlite ? +sqlite.toFixed(1) : "-", "응답 KB": size ? +(size / 1024).toFixed(0) : "-",
      });
      return mid;
    };
    const run = async (name: string, fn: (i: number) => Promise<{ status: number; data: unknown }>, sqlite?: number, before?: (i: number) => Promise<void>) => {
      for (let i = 0; i < 50; i++) {
        await before?.(i);
        await fn(i);
      }
      const list: number[] = [];
      let size = 0;
      for (let i = 0; i < N; i++) {
        await before?.(1000 + i);
        const { value, ms } = await timed(() => fn(1000 + i));
        if (value.status >= 500) throw new Error(`${name}: ${value.status}`);
        list.push(ms);
        size = Buffer.byteLength(typeof value.data === "string" ? value.data : JSON.stringify(value.data));
      }
      return add(name, list, sqlite, size);
    };

    // 새로 뜬 뒤 처음 일하는 요청 (기다릴 때 보낸 401 몇 번 말고는 처음)
    const started = await timed(() => c.call("/api/auth/register/start", { invite }));
    add("처음: register/start", [started.ms]);
    const { challengeId, options } = started.value.data.data;
    const response = device.register(options.challenge);
    const finished = await timed(() => c.call("/api/auth/register/finish", { challengeId, response, invite }));
    if (!finished.value.data.ok) throw new Error("등록 실패");
    add("처음: register/finish", [finished.ms]);
    const first = await timed(() => c.call("/api/workspace"));
    add("처음: workspace", [first.ms]);

    const anonymous = client(server.origin);
    floor = await run("정적 화면 /tasks", () => anonymous.call("/tasks"));
    await run("껍데기 화면 /wiki/<문서>", () => anonymous.call("/wiki/corporate-card"));
    await run("workspace (로그인 전 401)", () => anonymous.call("/api/workspace"));
    await run("workspace", () => c.call("/api/workspace"), sqliteMs(server.state));
    await run("work (처리 중인지 묻기)", () => c.call("/api/work"));
    await run("문서 이력 (버전 3개)", () => c.call("/api/wiki/corporate-card/revisions"));
    await run("문서 이력 (버전 101개)", () => c.call("/api/wiki/ppt-template-rules/revisions"));
    await run("settings", () => c.call("/api/settings"));
    const line = "법인카드는 1회 50만원을 넘으면 사전 품의가 필요해요. ";
    const text = (chars: number) => line.repeat(Math.ceil(chars / line.length)).slice(0, chars);
    const send = (kind: string, chars: number) => (i: number) => c.call("/api/rpc/addSourceText", [`${kind}${i}`, 0, text(chars)]);
    await run("올리기: 조각 (2천 자)", send("s", 2_000));
    await run("올리기: 조각 (4만 자, 가장 큰 조각)", send("l", 40_000));
    // 30만 자(거의 1MB) 문서: 조각 8개를 보낸 바로 뒤의 마무리 요청만 잰다
    const pieces = async (i: number) => {
      for (let part = 0; part < 8; part++) await c.call("/api/rpc/addSourceText", [`f${i}`, part, "가".repeat(part < 7 ? 40_000 : 20_000)]);
    };
    await run("올리기: 마무리 (30만 자, 879KB)", (i) => c.call("/api/rpc/addSource", [{ id: `f${i}`, title: "측정용", type: "note", fileType: "docx", total: 300_000, parts: 8 }]), undefined, pieces);
    await run("글자 내려받기 (30만 자)", () => c.call("/api/sources/f1000/text"));
    await run("workspace (그런 문서 150개가 쌓인 뒤)", () => c.call("/api/workspace"), sqliteMs(server.state));
    await run("work (그런 문서 150개가 쌓인 뒤)", () => c.call("/api/work"));
    await run("rpc/saveItem (하위 10개)", (i) =>
      c.call("/api/rpc/saveItem", [
        { id: `m${i}`, title: "측정용", kind: "task", status: "todo", tags: ["report", "focus"], wikiRefs: ["corporate-card"], createdAt: "2026-12-12",
          subItems: Array.from({ length: 10 }, (_, n) => ({ id: `s${n}`, title: `하위 ${n}`, done: false })) },
      ]),
    );
    const runner = (path: string, body: unknown) => anonymous.call(`/api/runner/${path}`, body, { Authorization: `Bearer ${RUNNER}` });
    const claim = () => runner("claim", { kinds: { "newb.memo": 240 }, state: "ok", loginExpiresAt: null });
    await run("실행기: 묻기 (할 일 없음)", claim);
    const memo = (i: number) => c.call("/api/rpc/addMemo", [{ id: `memo${i}`, text: line.repeat(10) }]).then(() => {});
    let held: Awaited<ReturnType<typeof claim>>["data"];
    await run("실행기: 가져가기 (위키 목록 포함)", async () => {
      const res = await claim();
      held = res.data;
      return res;
    }, undefined, memo);
    await runner(`jobs/${held.id}`, { claim: held.claim, release: true });
    // 목록마다 한도(20개)까지 찬 가장 큰 결과 → 항목 60개, 주의할 점 20개, 위키 변경
    const full = Object.fromEntries(Object.entries(MEMO_ANSWER).map(([k, v]) => [k, Array.isArray(v) ? Array.from({ length: 20 }, (_, n) => v[n % v.length]) : v])) as typeof MEMO_ANSWER;
    for (const [name, answer, offset] of [["보통", MEMO_ANSWER, 10_000], ["가장 큰 것", full, 20_000]] as const)
      await run(`실행기: 메모 결과 저장 (${name})`, () => runner(`jobs/${held.id}`, { claim: held.claim, result: toPlan(answer, held.input) }), undefined, async (i) => {
        // 앞에서 가져가기만 한 것들이 점유에서 풀려 섞이지 않게 먼저 치운다
        await memo(i + offset);
        held = (await claim()).data;
      });
    const startLogin: number[] = [];
    const finishLogin: number[] = [];
    for (let i = 0; i < 60; i++) {
      const s = await timed(() => c.call("/api/auth/login/start", {}));
      const { challengeId, options } = s.value.data.data;
      const response = device.login(options.challenge);
      const f = await timed(() => c.call("/api/auth/login/finish", { challengeId, response }));
      if (!f.value.data.ok) throw new Error("로그인 실패");
      if (i < 20) continue;
      startLogin.push(s.ms);
      finishLogin.push(f.ms);
    }
    add("auth/login/start", startLogin);
    add("auth/login/finish", finishLogin);
    console.table(rows.filter((r) => r.데이터 === label));
  });
});
