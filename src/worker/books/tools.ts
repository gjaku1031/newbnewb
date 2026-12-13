import type Anthropic from "@anthropic-ai/sdk";
import type { D1Database } from "@cloudflare/workers-types";
import { CHAT_LIMITS, type ChatBlock } from "@/lib/chat";
import { findPages, pagesAround, type BookPage } from "./search";

/**
 * 말풍선 챗봇이 책을 찾아 읽는 도구 (src/worker/chat.ts).
 * 화면은 Claude가 무엇을 찾겠다고 했는지만 주고받는다. 책 글은 단계마다 여기서 다시 찾아 Claude에게만 보낸다 — 화면으로도 기록으로도 나가지 않는다.
 */

export const BOOK_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "find_in_books",
    description:
      "사회복지사 1급 이론 책 네 권에서 낱말에 맞는 쪽을 잘 맞는 것부터 세 쪽까지 찾아 글을 준다. 개념을 나타내는 낱말 2~4개로 찾는다(예: '매개변수 조절변수'). 비슷한 말은 알아듣지 못하므로, 맞는 쪽이 없으면 책에서 쓸 만한 다른 말로 바꿔 찾는다(예: 구빈법, 빈민법).",
    input_schema: { type: "object", properties: { words: { type: "string", description: "찾을 낱말. 띄어서 적는다" } }, required: ["words"], additionalProperties: false },
  },
  {
    name: "read_book_pages",
    description: "find_in_books로 찾은 쪽과 그 앞뒤 한 쪽씩을 이어 읽는다. 찾은 글이 쪽 끝에서 끊겨 이어지는 내용이 필요할 때만 쓴다.",
    input_schema: { type: "object", properties: { id: { type: "integer", description: "찾은 쪽에 적힌 id" } }, required: ["id"], additionalProperties: false },
  },
];

const PAGES_FOUND = 3;

const show = (p: BookPage) => `[id ${p.id}] ${p.book}, ${p.page === null ? "쪽 번호 없음" : `${p.page}쪽`}${p.place && `\n위 제목: ${p.place}`}\n${p.text || "(연습문제나 목차라 글이 없다)"}`;

type Look = Extract<ChatBlock, { type: "tool_use" }>;

/** 찾은 것을 차례대로 글로. 여러 번이어도 DB에는 한 번만 다녀온다 (왕복마다 CPU를 쓴다) */
async function lookUp(d1: D1Database, looks: Look[]): Promise<string[]> {
  const asked = looks.map(({ name, input }) => {
    if (name === "find_in_books" && typeof input.words === "string") return { statement: findPages(d1, input.words, PAGES_FOUND), none: "맞는 쪽이 없다. 다른 말로 다시 찾거나, 책에서 찾지 못했다고 말한다." };
    if (name === "read_book_pages" && typeof input.id === "number") return { statement: pagesAround(d1, input.id), none: "없는 id다." };
    return { statement: null, none: "없는 도구이거나 넣은 값이 틀렸다." };
  });
  const statements = asked.flatMap((a) => a.statement ?? []);
  try {
    const found = statements.length ? await d1.batch<BookPage>(statements) : [];
    return asked.map(({ statement, none }) => {
      const pages = statement ? found[statements.indexOf(statement)].results : [];
      return pages.length ? pages.map(show).join("\n\n---\n\n") : none;
    });
  } catch (error) {
    // 찾은 말은 남기지 않는다
    console.error("[chat] 책 찾기 실패", error instanceof Error ? error.name : "");
    return looks.map(() => "지금은 책을 찾아볼 수 없다. 책을 보지 못했다고 말하고 아는 것으로 답한다.");
  }
}

/**
 * 지금까지의 단계를 Claude에게 다시 보낼 대화로: 도구를 부른 말과 그 결과가 번갈아 나온다.
 * 같은 단계는 늘 같은 글이 된다(같은 말로 찾으면 같은 쪽). 그래서 앞 단계의 캐시를 다시 쓰고, 생각한 글(thinking)도 그대로 이어진다.
 */
export async function bookTurns(d1: D1Database, steps: readonly ChatBlock[][]): Promise<Anthropic.Beta.BetaMessageParam[]> {
  const looks = steps.flat().filter((b) => b.type === "tool_use");
  const { looks: most } = CHAT_LIMITS;
  const found = await lookUp(d1, looks.slice(0, most));
  let nth = 0;
  return steps.flatMap((step): Anthropic.Beta.BetaMessageParam[] => {
    const results = step
      .filter((b) => b.type === "tool_use")
      .map(({ id }) => {
        const text = found[nth++] ?? "";
        const over = nth >= most ? "\n\n(찾고 읽는 횟수를 다 썼다. 더 찾지 말고 지금까지 찾은 것으로 답한다.)" : "";
        // 또 찾을 수 있을 때만 여기까지를 캐시에 적는다. 이 질문 안에서만 쓰므로 5분이면 된다
        const again = nth === looks.length && nth < most;
        return { type: "tool_result" as const, tool_use_id: id, content: (text + over).trim(), ...(again && { cache_control: { type: "ephemeral" as const } }) };
      });
    return [{ role: "assistant", content: step }, { role: "user", content: results }];
  });
}
