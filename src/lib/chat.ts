/** 말풍선 챗봇: 화면과 서버가 함께 쓰는 모양과 한도 */

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

export const CHAT_LIMITS = {
  /** 질문 하나의 글자 수 */
  question: 4_000,
  /** 한 번에 보내는 대화 전체의 글자 수 (지난 질문과 답 포함) */
  conversation: 20_000,
  /** 한 번에 보내는 말의 수 */
  turns: 40,
  /** 답 하나의 토큰 수 (Claude가 생각하는 몫 포함) */
  answerTokens: 4_096,
  /** 한 사람이 하루(한국 시간)에 물을 수 있는 횟수 */
  perDay: 50,
} as const;

const size = (turns: readonly ChatTurn[]) => turns.reduce((sum, t) => sum + t.text.length, 0);

/** 질문으로 시작해 질문으로 끝나고, 질문과 답이 번갈아 나오며, 한도 안인지 */
export const isSendable = (turns: readonly ChatTurn[]) =>
  turns.length % 2 === 1 &&
  turns.length <= CHAT_LIMITS.turns &&
  size(turns) <= CHAT_LIMITS.conversation &&
  turns.at(-1)!.text.length <= CHAT_LIMITS.question &&
  turns.every((t, i) => t.role === (i % 2 ? "assistant" : "user") && t.text.trim() !== "");

/**
 * 보낼 대화를 고른다. 답을 받지 못한 질문은 빼고, 길면 오래된 것부터 뺀다.
 * dropped: 길어서 빠진 것이 있는지
 */
export function toSend(all: readonly ChatTurn[]): { turns: ChatTurn[]; dropped: boolean } {
  const question = all.at(-1)!;
  const pairs: ChatTurn[][] = [];
  for (let i = 0; i < all.length - 1; i++) if (all[i].role === "user" && all[i + 1].role === "assistant") pairs.push([all[i], all[i + 1]]);
  let turns = [question];
  for (const pair of pairs.reverse()) {
    const more = [...pair, ...turns];
    if (more.length > CHAT_LIMITS.turns || size(more) > CHAT_LIMITS.conversation) break;
    turns = more;
  }
  return { turns: turns.map(({ role, text }) => ({ role, text })), dropped: turns.length < pairs.length * 2 + 1 };
}

/** refused: Claude가 답하지 않음, cut: 길이 한도에서 끊김 */
export type ChatEnd = "done" | "cut" | "refused";

/** 답을 받다가 생긴 오류. 글은 그대로 화면에 보인다 */
export class ChatError extends Error {}

const LOST = "답을 받다가 연결이 끊겼어요.";

interface StreamEvent {
  type: string;
  delta?: { type?: string; text?: string; stop_reason?: string };
  error?: { type?: string };
}

/** Claude API가 보내는 이벤트(SSE)를 읽는다. 서버는 CPU를 아끼려고 받은 그대로 넘긴다 */
export async function readAnswer(body: ReadableStream<Uint8Array>, onText: (text: string) => void): Promise<ChatEnd> {
  const reader = body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>).getReader();
  let rest = "";
  let reason: string | undefined;
  for (;;) {
    const { done, value } = await reader.read().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      throw new ChatError(LOST);
    });
    if (done) throw new ChatError(LOST);
    const lines = (rest + value).split(/\r?\n/);
    rest = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const event = JSON.parse(line.slice(5)) as StreamEvent;
      if (event.type === "content_block_delta" && event.delta?.type === "text_delta") onText(event.delta.text ?? "");
      else if (event.type === "message_delta") reason = event.delta?.stop_reason ?? reason;
      else if (event.type === "error") throw new ChatError(event.error?.type === "overloaded_error" ? "지금 Claude가 붐벼서 답이 끊겼어요. 잠시 뒤 다시 물어보세요." : LOST);
      else if (event.type === "message_stop") return reason === "refusal" ? "refused" : reason === "max_tokens" ? "cut" : "done";
    }
  }
}
