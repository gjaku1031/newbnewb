import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { it } from "vitest";
import { CHAT_LIMITS } from "@/lib/chat";
import { softAuthenticator } from "./authenticator";
import { fakeAnthropic } from "./fake/anthropic";
import { client, startServer } from "./server";

/** 말풍선 챗봇의 CPU (측정 방법과 한계는 cpu.measure.ts와 같다): npm run cf:build && MEASURE=chat npx vitest run --config vitest.cf.config.mts --silent=false */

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

it("챗봇 CPU", { timeout: 600_000 }, async () => {
  const claude = await fakeAnthropic();
  const rows: Record<string, string | number>[] = [];
  const firsts: number[] = [];
  const seconds: number[] = [];
  for (let round = 0; round < 5; round++) {
    const server = await startServer(8881, { args: claude.vars() });
    const pid = workerdOf(server.state);
    const c = client(server.origin);
    const device = softAuthenticator(server.origin);
    const invite = server.invite();
    const { challengeId, options } = (await c.call("/api/auth/register/start", { invite })).data.data;
    await c.call("/api/auth/register/finish", { challengeId, response: device.register(options.challenge), invite });
    const timed = async (fn: () => Promise<unknown>) => {
      const before = cpuNs(pid);
      await fn();
      return (cpuNs(pid) - before) / 1e6;
    };
    const chat = (messages: object[]) => async () => {
      const { status } = await c.call("/api/chat", { messages });
      if (status !== 200) throw new Error(`${status}`);
    };
    const short = [{ role: "user", text: "점심 뭐 먹지?" }];
    claude.set({ answer: "김치찌개가 무난해요. ".repeat(20) });
    firsts.push(await timed(chat(short)));
    seconds.push(await timed(chat(short)));
    if (round === 4) {
      const run = async (name: string, fn: () => Promise<unknown>) => {
        const list: number[] = [];
        for (let i = 0; i < 90; i++) {
          if (i % 40 === 0) server.sql("delete from scheduled_runs");
          const ms = await timed(fn);
          if (i >= 30) list.push(ms);
        }
        rows.push({ 요청: name, 중앙: +pct(list, 0.5).toFixed(1), "95%": +pct(list, 0.95).toFixed(1) });
      };
      await run("정적 화면 /tasks (로컬 실행기 몫)", () => c.call("/tasks"));
      await run("auth/me", () => c.call("/api/auth/me"));
      await run("챗봇: 짧은 답 (240자)", chat(short));
      claude.set({ answer: "김치찌개가 무난해요. ".repeat(600) });
      await run("챗봇: 긴 답 (7,200자, 조각 1,800개)", chat(short));
      const long = [{ role: "user", text: "가".repeat(3_000) }, { role: "assistant", text: "나".repeat(CHAT_LIMITS.conversation - 4_000) }, { role: "user", text: "다".repeat(1_000) }];
      claude.set({ answer: "네." });
      await run("챗봇: 가장 긴 대화 (2만 자)", chat(long));
    }
    server.stop();
  }
  claude.stop();
  console.log("새로 뜬 뒤 첫 질문", firsts.map((n) => n.toFixed(1)).join(" "), "/ 두 번째", seconds.map((n) => n.toFixed(1)).join(" "));
  console.table(rows);
});
