import { it } from "vitest";
import { readAnswer, type ChatTurn } from "@/lib/chat";
import { softAuthenticator } from "./authenticator";
import { client, startServer } from "./server";

/**
 * 진짜 Claude에게 짧은 질문 다섯 개 (돈이 든다. 시험이 아니라 눈으로 보는 확인).
 * 키는 환경 변수 ANTHROPIC_API_KEY로만 넘긴다:
 *   CLOUDFLARE_INCLUDE_PROCESS_ENV=true MEASURE=chatreal npx vitest run --config vitest.cf.config.mts --silent=false
 */
it("진짜 Claude", { timeout: 500_000 }, async () => {
  const server = await startServer(8921);
  const c = client(server.origin);
  const device = softAuthenticator(server.origin);
  const invite = server.invite("study");
  const { challengeId, options } = (await c.call("/api/auth/register/start", { invite })).data.data;
  await c.call("/api/auth/register/finish", { challengeId, response: device.register(options.challenge), invite });

  const ask = async (messages: ChatTurn[]) => {
    const started = Date.now();
    const { status, data } = await c.call("/api/chat", { messages });
    if (status !== 200) {
      console.log("상태", status, data);
      return "";
    }
    let text = "";
    const end = await readAnswer(new Response(data).body!, (more) => (text += more));
    const events = [...(data as string).matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]));
    const { model, usage } = events.find((e) => e.type === "message_start").message;
    const u = { ...usage, ...events.findLast((e) => e.type === "message_delta").usage };
    const cost = (u.input_tokens * 4 + u.cache_creation_input_tokens * 5 + u.cache_read_input_tokens * 0.2 + u.output_tokens * 20) / 1e6;
    console.log(
      `### ${messages.at(-1)!.text}\n[${end}] ${Date.now() - started}ms ${model} 입력 ${u.input_tokens} 저장 ${u.cache_creation_input_tokens} 다시읽기 ${u.cache_read_input_tokens} 출력 ${u.output_tokens} 글자 ${text.length} 조각 ${events.length} $${cost.toFixed(4)}\n${text}`,
    );
    return text;
  };
  const user = (text: string): ChatTurn => ({ role: "user", text });
  try {
    const first = user("사회복지사 1급 시험 응시 자격을 쉽게 알려줘");
    const answer = await ask([first]);
    if (answer) await ask([first, { role: "assistant", text: answer }, user("그럼 2급이 없어도 돼?")]);
    await ask([user("거래처에 회의 하루 미루자고 보낼 문자 하나 써줘")]);
    await ask([user("내 메모에 오늘 뭐 하라고 적혀 있어?")]);
    await ask([user("오늘 무슨 요일이야? 그리고 어제 나온 뉴스 알려줘")]);
  } finally {
    server.stop();
  }
});
