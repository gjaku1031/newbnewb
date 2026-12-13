import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { it } from "vitest";
import { readAnswer, type ChatBlock } from "@/lib/chat";
import { softAuthenticator } from "./authenticator";
import { client, startServer } from "./server";

/**
 * 진짜 Claude가 실제 책을 찾아 답하는지 (돈이 든다. 시험이 아니라 눈으로 보는 확인).
 * BOOKS: 책 SQL이 있는 폴더 (저장소 밖), ASK: 질문을 |로 나눠 적은 것. 키는 환경 변수 ANTHROPIC_API_KEY로만 넘긴다:
 *   CLOUDFLARE_INCLUDE_PROCESS_ENV=true MEASURE=bookreal npx vitest run --config vitest.cf.config.mts --silent=false
 */
it("책을 찾아 답하기", { timeout: 500_000 }, async () => {
  const { BOOKS = "", ASK = "" } = process.env;
  const server = await startServer(8941);
  try {
    for (const file of readdirSync(BOOKS).filter((f) => /^book-\d\.sql$/.test(f)))
      execFileSync("npx", ["wrangler", "d1", "execute", "newb", "--local", "--persist-to", server.state, "--file", join(BOOKS, file)], { stdio: "pipe", env: { ...process.env, CI: "1" } });
    const c = client(server.origin);
    const device = softAuthenticator(server.origin);
    const invite = server.invite("study");
    const { challengeId, options } = (await c.call("/api/auth/register/start", { invite })).data.data;
    await c.call("/api/auth/register/finish", { challengeId, response: device.register(options.challenge), invite });

    for (const question of ASK.split("|")) {
      const steps: ChatBlock[][] = [];
      const lines: string[] = [];
      let text = "";
      let sum = 0;
      for (;;) {
        const started = Date.now();
        const { status, data } = await c.call("/api/chat", { messages: [{ role: "user", text: question }], steps });
        if (status !== 200) throw new Error(`${status} ${JSON.stringify(data)}`);
        const { end, blocks } = await readAnswer(new Response(data).body!, { text: (more) => (text += more) });
        const events = [...(data as string).matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]));
        const u = { ...events.find((e) => e.type === "message_start").message.usage, ...events.findLast((e) => e.type === "message_delta").usage };
        // 첫 질문이라 저장은 모두 5분짜리다
        const cost = (u.input_tokens * 4 + u.cache_creation_input_tokens * 5 + u.cache_read_input_tokens * 0.2 + u.output_tokens * 20) / 1e6;
        sum += cost;
        const tools = blocks.flatMap((b) => (b.type === "tool_use" ? [`${b.name} ${JSON.stringify(b.input)}`] : []));
        lines.push(`[${end}] ${Date.now() - started}ms 입력 ${u.input_tokens} 저장 ${u.cache_creation_input_tokens} 다시읽기 ${u.cache_read_input_tokens} 출력 ${u.output_tokens} $${cost.toFixed(4)} ${tools.join(" / ")}`);
        if (end !== "look") break;
        steps.push(blocks);
      }
      console.log(`### ${question}\n${lines.join("\n")}\n모두 $${sum.toFixed(4)}\n${text}`);
    }
  } finally {
    server.stop();
  }
});
