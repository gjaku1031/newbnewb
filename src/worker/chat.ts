import Anthropic from "@anthropic-ai/sdk";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { CHAT_LIMITS, isSendable, type ChatTurn } from "@/lib/chat";
import type { Role } from "@/lib/role";
import type { Ctx, SessionUser } from "./context";
import type { Db } from "./db/client";
import type { Env } from "./env";
import { HttpError, readJson } from "./http";

/**
 * 말풍선 챗봇 (POST /api/chat). owner와 study 모두 쓴다.
 * - Claude에게 가는 것은 창에 적은 대화와 아래 안내문뿐이다. DB에서 읽는 것은 오늘 몇 번 물었는지만
 * - 대화는 저장하지 않고 기록에도 남기지 않는다
 * - 답은 Claude API가 준 이벤트를 풀지 않고 그대로 흘려보낸다: 조각마다 풀면 긴 답에서 요청당 CPU 10ms를 넘길 수 있다. 푸는 것은 화면(src/lib/chat.ts)
 */

const MODEL = "claude-opus-5-5";

const GUIDE = `newb라는 앱의 말풍선에서 아무 질문에나 답한다. 묻는 사람은 한국의 직장인이거나 시험을 준비하는 사람이다.

- 묻는 말에 바로 답하고 짧게 끝낸다. 길이는 질문에 맞춘다. 자세히 알려 달라고 하면 길게 쓴다.
- 작은 창에서 읽는다. 짧은 문단과 목록으로 쓰고, 표와 LaTeX 수식은 쓰지 않는다.
- 이 앱의 메모·할 일·위키·공부 문제는 보이지 않는다. 필요하면 내용을 붙여 달라고 한다.
- 인터넷을 찾아볼 수 없다. 최근에 바뀌었을 수 있는 것은 그렇다고 말하고 어디서 확인할지 알려 준다.`;

const Body = z.object({
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string() }).strict()).refine(isSendable),
}).strict();

const kstDay = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);

/**
 * 오늘 몫에서 한 번을 쓴다. 다 썼으면 false. 세는 것과 쓰는 것이 한 문장이라 동시에 물어도 넘지 않는다.
 * 하루 한 번 작업의 표(scheduled_runs)를 쓴다: 오늘의 17번째 질문 = 작업 'chat.owner.17'. 지난날 줄은 치운다.
 */
async function takeTurn(db: Db, role: Role): Promise<boolean> {
  const day = kstDay();
  const [from, to] = [`chat.${role}.`, `chat.${role}/`];
  const { results } = await db.$client
    .prepare(
      `insert into scheduled_runs (job, run_date)
       select ?1 || (n + 1), ?3 from (select count(*) n from scheduled_runs where job >= ?1 and job < ?2 and run_date = ?3) where n < ?4
       returning job`,
    )
    .bind(from, to, day, CHAT_LIMITS.perDay)
    .all<{ job: string }>();
  // 그날의 첫 질문이 앞날의 줄을 치운다
  if (results[0]?.job === `${from}1`) await db.run(sql`delete from scheduled_runs where job >= ${from} and job < ${to} and run_date < ${day}`);
  return results.length > 0;
}

/** 연결 객체는 키마다 한 번만 만든다 */
let made: { key: string; client: Anthropic } | undefined;
function connect(env: Env, key: string) {
  if (made?.key !== key) made = { key, client: new Anthropic({ ...OPTIONS, apiKey: key, baseURL: env.ANTHROPIC_BASE_URL || "https://api.anthropic.com" }) };
  return made.client;
}
const OPTIONS = { authToken: null, timeout: 60_000, maxRetries: 1, logLevel: "off" } as const;

const ask = (client: Anthropic, turns: readonly ChatTurn[]) =>
  client.beta.messages
    .create({
      model: MODEL,
      max_tokens: CHAT_LIMITS.answerTokens,
      output_config: { effort: "low" },
      // 안전 검사가 거절하면 Anthropic이 고른 다른 모델이 같은 요청 안에서 답한다
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      cache_control: { type: "ephemeral" },
      system: `${GUIDE}\n\n오늘은 ${kstDay()}이다(한국 시간).`,
      messages: turns.map(({ role, text }) => ({ role, content: text })),
      stream: true,
    })
    .asResponse();

/**
 * SDK를 Worker가 뜰 때 미리 한 번 돌려 둔다 (까닭은 warmup.ts와 같다). 로컬에서 새로 뜬 뒤 첫 질문이 쓰는 CPU가 약 10ms 준다.
 * 밖으로 나가는 요청은 없다. 뜰 때는 시간 제한을 걸 수 없어 보내기 직전에 멈추는데, 준비는 거기까지면 대부분 끝난다.
 */
export async function warmUpChat() {
  const messages: ChatTurn[] = [{ role: "user", text: "안녕" }];
  Body.safeParse({ messages });
  await ask(new Anthropic({ ...OPTIONS, apiKey: "warmup", baseURL: "https://warmup.invalid", fetch: async () => new Response("") }), messages).catch(() => {});
}

/** Claude API의 오류를 사람이 알아들을 말로. 로그인 화면으로 보내는 401은 쓰지 않는다 */
function explain(error: unknown): HttpError {
  if (error instanceof Anthropic.APIConnectionError) return new HttpError(502, "Claude에 연결하지 못했어요. 잠시 뒤 다시 물어보세요.");
  if (!(error instanceof Anthropic.APIError)) throw error;
  // 대화 내용이 섞일 수 있는 오류 글은 남기지 않는다
  console.error("[chat] Claude API 오류", error.status, error.type, error.requestID);
  const code = (error.error as { error?: { details?: { error_code?: string } } } | undefined)?.error?.details?.error_code;
  if (error.status === 402 || code === "enforced_spend_limit_reached") return new HttpError(503, "이번 달 Claude API 크레딧을 다 썼어요. 크레딧이 다시 차면 쓸 수 있어요.");
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return new HttpError(503, "Claude API 키가 맞지 않거나 꺼져 있어요.");
  if (error instanceof Anthropic.RateLimitError) return new HttpError(503, "짧은 시간에 너무 많이 물었어요. 1분쯤 뒤 다시 물어보세요.");
  // 보내는 모양은 늘 같으므로 400은 대개 콘솔에서 정한 사용 한도에 닿은 것이다 (문서: 조직·작업공간 사용 한도는 400)
  if (error instanceof Anthropic.BadRequestError) return new HttpError(503, "Claude API가 질문을 받지 않았어요. 크레딧이나 정해 둔 사용 한도를 다 썼을 수 있어요.");
  return new HttpError(503, (error.status ?? 500) >= 500 ? "지금 Claude가 붐벼요. 잠시 뒤 다시 물어보세요." : "Claude가 답하지 못했어요.");
}

export async function chat(c: Ctx, user: SessionUser): Promise<Response> {
  const { messages } = Body.parse(await readJson(c.request, 200_000));
  const key = c.env.ANTHROPIC_API_KEY;
  if (!key) throw new HttpError(503, "아직 Claude API 키를 넣지 않아 답할 수 없어요.");
  if (!(await takeTurn(c.db, user.role))) throw new HttpError(429, `오늘 물을 수 있는 ${CHAT_LIMITS.perDay}번을 다 썼어요. 밤 12시가 지나면 다시 물을 수 있어요.`);
  const answer = await ask(connect(c.env, key), messages).catch((error: unknown) => {
    throw explain(error);
  });
  return new Response(answer.body, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform" } });
}
