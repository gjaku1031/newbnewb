import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "vitest";
import { softAuthenticator } from "./authenticator";
import { fakeAnthropic } from "./fake/anthropic";
import { seedBooks } from "./fake/books";
import { client, startServer } from "./server";

/** 말풍선 챗봇의 CPU (측정 방법과 한계는 cpu.measure.ts와 같다): npm run cf:build && MEASURE=chat npx vitest run --config vitest.cf.config.mts --silent=false. 몇 줄만 잴 때는 ONLY="노트|auth" */

function workerdOf(state: string) {
  for (const pid of readdirSync("/proc").filter((p) => /^\d+$/.test(p))) {
    try {
      if (!readFileSync(`/proc/${pid}/comm`, "utf8").startsWith("workerd")) continue;
      if (readdirSync(`/proc/${pid}/fd`).some((fd) => readlinkSync(`/proc/${pid}/fd/${fd}`).startsWith(state))) return pid;
    } catch {}
  }
  throw new Error("workerd를 찾지 못했어요");
}
const cpuNs = (pid: string) => readdirSync(`/proc/${pid}/task`).reduce((sum, t) => { try { return sum + Number(readFileSync(`/proc/${pid}/task/${t}/schedstat`, "utf8").split(" ")[0]); } catch { return sum; } }, 0);
const pct = (list: number[], p: number) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))];

/**
 * 본문을 받아 가짜 Claude의 답을 그대로 흘려보내기만 하는 Worker. 챗봇처럼 D1을 세 번 부른다(로그인, 노트 크기의 글, 횟수 적기).
 * 로컬에서는 D1도 같은 프로세스에서 돌아 값이 커진다. 같은 크기의 질문에서 이 값을 뺀 것이 우리 코드의 몫이다
 */
async function idleWorker(upstream: string) {
  const dir = mkdtempSync(join(tmpdir(), "newb-idle-"));
  writeFileSync(join(dir, "w.js"), `export default { async fetch(r, env) { const body = await r.text(); if (!body) return new Response("ok"); await env.DB.prepare("select 1").first(); await env.DB.prepare("select ? x").bind("가나다라 ==마바== ".repeat(2800)).first(); await env.DB.prepare("create table if not exists t (n)").run(); const a = await fetch("${upstream}/v1/messages", { method: "POST", headers: { "content-type": "application/json" }, body }); return new Response(a.body); } };`);
  const child = spawn("npx", ["wrangler", "dev", join(dir, "w.js"), "--port", "8897", "--compatibility-date", "2026-12-01", "--config", join(dir, "none.json"), "--persist-to", join(dir, "state")], { detached: true, stdio: "ignore", env: { ...process.env, CI: "1" } });
  const stop = () => {
    try { process.kill(-child.pid!, "SIGTERM"); } catch {}
    rmSync(dir, { recursive: true, force: true });
  };
  writeFileSync(join(dir, "none.json"), JSON.stringify({ name: "idle", d1_databases: [{ binding: "DB", database_name: "idle", database_id: "idle" }] }));
  for (let i = 0; !(await fetch("http://localhost:8897").then((r) => r.ok, () => false)); i++) {
    if (i > 400) { stop(); throw new Error("빈 Worker가 뜨지 않았어요"); }
    await new Promise((done) => setTimeout(done, 250));
  }
  // wrangler는 workerd를 둘 띄운다(중계, 실행). D1 파일을 연 쪽이 실행하는 것이다
  await fetch("http://localhost:8897", { method: "POST", body: JSON.stringify({ messages: [] }) }).then((r) => r.text());
  const pid = workerdOf(dir);
  return { pid, stop };
}

it("챗봇 CPU", { timeout: 3_600_000 }, async () => {
  const claude = await fakeAnthropic();
  const rows: Record<string, string | number>[] = [];
  const firsts: number[] = [];
  const seconds: number[] = [];
  for (let round = process.env.ONLY ? 4 : 0; round < 5; round++) {
    const server = await startServer(8881, { args: claude.vars() });
    const pid = workerdOf(server.state);
    const c = client(server.origin);
    const device = softAuthenticator(server.origin);
    const invite = server.invite();
    const { challengeId, options } = (await c.call("/api/auth/register/start", { invite })).data.data;
    await c.call("/api/auth/register/finish", { challengeId, response: device.register(options.challenge), invite });
    const timed = async (fn: () => Promise<unknown>, of = pid) => {
      const before = cpuNs(of);
      await fn();
      return (cpuNs(of) - before) / 1e6;
    };
    const chat = (messages: object[], problem?: object, steps?: object[], note?: object) => async () => {
      const { status } = await c.call("/api/chat", { messages, problem, note, steps });
      if (status !== 200) throw new Error(`${status}`);
    };
    const short = [{ role: "user", text: "점심 뭐 먹지?" }];
    claude.set({ answer: "김치찌개가 무난해요. ".repeat(20) });
    firsts.push(await timed(chat(short)));
    seconds.push(await timed(chat(short)));
    if (round === 4) {
      const run = async (name: string, fn: () => Promise<unknown>, of = pid) => {
        if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return;
        const list: number[] = [];
        for (let i = 0; i < 90; i++) {
          if (i % 40 === 0) server.sql("delete from scheduled_runs");
          const ms = await timed(fn, of);
          if (i >= 30) list.push(ms);
        }
        rows.push({ 요청: name, 중앙: +pct(list, 0.5).toFixed(1), "95%": +pct(list, 0.95).toFixed(1) });
        // 서버가 바빠 도중에 끊겨도 잰 것은 남게
        console.log(JSON.stringify(rows.at(-1)));
      };
      await run("정적 화면 /tasks (로컬 실행기 몫)", () => c.call("/tasks"));
      await run("auth/me", () => c.call("/api/auth/me"));
      await run("챗봇: 짧은 답 (240자)", chat(short));
      claude.set({ answer: "김치찌개가 무난해요. ".repeat(600) });
      await run("챗봇: 긴 답 (7,200자, 조각 1,800개)", chat(short));
      claude.set({ answer: "네." });
      // 실제 문제는 해설까지 대개 1,700자, 가장 긴 것이 3,300자
      const detail = { why: ["가나다 ".repeat(150)], choices: Array(5).fill("라마바 ".repeat(40)), tip: "사아자", cites: { c1: { book: "책", page: 1, title: "제목", lines: Array(10).fill("차카타 ".repeat(30)) } } };
      server.sql(`insert into study_questions (id, subject, chapter, freq, rate, stem, choices, answer, explanation, detail) values ('24-01-01', 1, 1, 3, 50, '문제', '["1","2","3","4","5"]', 2, '풀이', '${JSON.stringify(detail)}')`);
      const problem = { id: "24-01-01", order: [1, 2, 3, 4, 0], picked: 0 };
      // 실제 노트는 대개 11KB, 가장 큰 것이 127줄 21KB
      const body = { lines: Array.from({ length: 127 }, (_, i) => ({ kind: "text", id: `l${i}`, text: `${i} ==가나== 다라마바사 `.repeat(6) })), summary: [], quiz: [], cites: {} };
      server.sql(`insert into study_notes values (1, 1, '${JSON.stringify(body)}')`);
      server.sql(`insert into study_adds (id, who, subject, chapter, line, line_text, text) values ${body.lines.slice(0, 50).map((l) => `('${l.id}', 'owner', 1, 1, '${l.id}', '${l.text}', '${"더한 설명 ".repeat(30)}')`).join(", ")}`);
      const note = { subject: 1, chapter: 1, line: "l5" };
      const talk = (sentence: string, chars: number) => Array.from({ length: 101 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: sentence.repeat(Math.ceil(chars / 101 / sentence.length)) }));
      const korean = "사회복지사는 개인과 가족, 집단과 지역사회를 돕는다.\n";
      const idle = await idleWorker(claude.url);
      const pass = (messages: object[]) => async () => {
        const res = await fetch("http://localhost:8897", { method: "POST", headers: { Connection: "close" }, body: JSON.stringify({ stream: true, messages }) });
        if (!res.ok) throw new Error(`${res.status}`);
        await res.text();
      };
      await run("빈 Worker: 짧은 질문", pass(short), idle.pid);
      await run("빈 Worker: 한국어 11만 자", pass(talk(korean, 110_000)), idle.pid);
      idle.stop();
      await run("챗봇: 짧은 질문, 짧은 답", chat(short));
      await run("챗봇: 짧은 질문 + 문제", chat(short, problem));
      await run("챗봇: 짧은 질문 + 가장 큰 노트와 더한 설명 50개", chat(short, undefined, undefined, note));
      await run("노트 열기 (가장 큰 노트와 더한 설명 50개)", () => c.call("/api/study/notes/1-1"));
      await run("챗봇: 한국어 11만 자 + 가장 큰 노트와 더한 설명 50개", chat(talk(korean, 110_000), undefined, undefined, note));
      await run("챗봇: 한국어 11만 자 (10만 토큰쯤) + 문제", chat(talk(korean, 110_000), problem));
      // 책 글은 실제와 비슷한 크기로(세 쪽에 5천 자쯤). D1이 실제 책에서 점수를 매기는 시간은 여기에 없다 — DB를 기다리는 시간이라 Worker CPU로 치지 않는다
      seedBooks(server);
      server.sql(`update book_pages set text = '${"사회복지 실천의 과정과 방법을 적은 글. ".repeat(75)}'`);
      const look = (id: string) => [{ type: "thinking", thinking: "", signature: "A".repeat(600) }, { type: "tool_use", id, name: "read_book_pages", input: { id: 1009 } }];
      await run("챗봇: 짧은 질문 + 책 한 번", chat(short, undefined, [look("a")]));
      await run("챗봇: 짧은 질문 + 책 세 번", chat(short, undefined, [look("a"), look("b"), look("c")]));
      await run("챗봇: 한국어 11만 자 + 문제 + 책 세 번 (가장 큰 경우)", chat(talk(korean, 110_000), problem, [look("a"), look("b"), look("c")]));
      await run("챗봇: 영어 31만 자 (10만 토큰쯤) + 문제", chat(talk("The quick brown fox jumps over the lazy dog.\n", 310_000), problem));
    }
    server.stop();
  }
  claude.stop();
  console.log("새로 뜬 뒤 첫 질문", firsts.map((n) => n.toFixed(1)).join(" "), "/ 두 번째", seconds.map((n) => n.toFixed(1)).join(" "));
  console.table(rows);
});
