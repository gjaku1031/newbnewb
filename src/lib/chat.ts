import { ADD_MAX, type AddPlace } from "@/modules/study/types";

/** 말풍선 챗봇: 화면과 서버가 함께 쓰는 모양과 한도 */

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
  /** 질문: 보면서 물은 공부 문제의 번호(24-06-06)나 노트의 과목-단원(6-6) */
  about?: string;
  /** 답: 노트나 해설에 넣을 글의 미리보기. Claude가 도구에 적은 그대로 */
  draft?: { place: string; text: string };
}

/** 공부 화면에서 지금 보는 문제. 내용은 서버가 찾아 붙인다 */
export interface ChatProblem {
  id: string;
  /** 화면에 놓인 선택지 순서 (원래 번호를 나열) */
  order: number[];
  /** 고른 선택지의 원래 번호, 모르겠으면 -1. '정답 확인' 전이면 null이고, 그때는 정답과 해설을 보내지 않는다 */
  picked: number | null;
}

/** 공부 화면에서 지금 보는 정리 노트 */
export interface ChatNote {
  subject: number;
  chapter: number;
  /** 사용자가 누른 줄의 id */
  line: string | null;
}

/** 지금 보는 것. name과 lines는 화면에서만 쓰고 서버에 보내지 않는다. lines: 설명을 더할 수 있는 줄(노트의 줄, 문제의 선택지) */
export type ChatSeen = { name: string; lines: { id: string; text: string }[] } & ({ problem: ChatProblem; note?: undefined } | { note: ChatNote; problem?: undefined });
export const aboutOf = (seen: ChatSeen) => (seen.problem ? seen.problem.id : `${seen.note.subject}-${seen.note.chapter}`);
/** 지금 보는 것에 설명을 더할 수 있는지. 문제는 정답을 확인한 뒤에만 */
export const canAdd = (seen: ChatSeen) => !seen.problem || seen.problem.picked !== null;

/** 미리보기를 만드는 도구의 이름. 저장은 사용자가 '넣기'를 눌러야 된다 */
export const PREVIEW_TOOL = "preview_addition";

/** 화면에 보이는 미리보기 */
export interface Draft {
  /** 저장할 때의 고유 번호. 여러 번 보내도 한 번만 저장된다 */
  id: string;
  place: string;
  text: string;
  /** 넣을 노트나 문제와 그 이름 */
  to: AddPlace;
  name: string;
  /** 이 줄 아래에 넣는다. null이면 맨 끝 */
  line: { id: string; text: string } | null;
  saved?: boolean;
}

/** Claude가 도구에 적은 것을 미리보기로. 만들 수 없으면 까닭(글)을 준다 */
export function toDraft(input: Record<string, unknown>, seen: ChatSeen | undefined): Draft | string {
  if (!seen) return "정리 노트나 문제를 연 채로 말하면 넣을 수 있어요.";
  if (!canAdd(seen)) return "정답을 확인한 뒤에 해설에 넣을 수 있어요.";
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text) return "넣을 글을 만들지 못했어요. 다시 말해 주세요.";
  if (text.length > ADD_MAX) return "넣을 글이 너무 길어요. 더 짧게 넣어 달라고 말해 주세요.";
  const place = typeof input.place === "string" ? input.place.trim().slice(0, 40) : "";
  // 문제의 자리는 화면에 놓인 선택지 번호다
  const id = seen.problem ? `${seen.problem.order[Number.parseInt(place) - 1]}` : place.replace(/[[\]]/g, "");
  return {
    id: crypto.randomUUID(),
    place,
    text,
    to: seen.problem ? { questionId: seen.problem.id } : { subject: seen.note.subject, chapter: seen.note.chapter },
    name: seen.problem ? `${seen.name} 해설` : seen.name,
    line: seen.lines.find((l) => l.id === id) ?? null,
  };
}

export const CHAT_LIMITS = {
  /** 질문 하나의 글자 수 */
  question: 4_000,
  /** 쌓아 두고 함께 보내는 대화의 토큰 수. 넘으면 오래된 것부터 뺀다 */
  tokens: 100_000,
  /** 뺄 때는 여기까지 줄인다. 조금씩 빼면 물을 때마다 앞부분이 바뀌어 캐시를 쓰지 못하고 질문 하나에 $0.8쯤 든다 */
  tokensAfterDrop: 80_000,
  /** 대화 양 표시가 주황, 빨강이 되는 토큰 수 */
  orange: 30_000,
  red: 50_000,
  /** 서버가 받는 가장 큰 대화의 글자 수와 말의 수, 요청의 크기. 보통은 토큰 한도에 먼저 닿는다 (한국어는 토큰 하나에 1글자쯤, 영어는 3글자쯤) */
  conversation: 400_000,
  turns: 1_001,
  bytes: 1_300_000,
  /** 답 하나의 토큰 수 (Claude가 생각하는 몫 포함) */
  answerTokens: 4_096,
  /** 질문 하나에 책을 찾고 읽는 횟수 */
  looks: 3,
  /** 질문 하나에 책을 찾느라 이어 묻는 횟수. 보통 looks에 먼저 닿는다 */
  steps: 5,
  /** 한 사람이 하루(한국 시간)에 물을 수 있는 횟수 */
  perDay: 50,
} as const;

const size = (turns: readonly ChatTurn[]) => turns.reduce((sum, t) => sum + t.text.length + (t.draft?.text.length ?? 0), 0);

/** 질문으로 시작해 질문으로 끝나고, 질문과 답이 번갈아 나오며, 한도 안인지 */
export const isSendable = (turns: readonly ChatTurn[]) =>
  turns.length % 2 === 1 &&
  turns.length <= CHAT_LIMITS.turns &&
  size(turns) <= CHAT_LIMITS.conversation &&
  turns.at(-1)!.text.length <= CHAT_LIMITS.question &&
  turns.every((t, i) => t.role === (i % 2 ? "assistant" : "user") && (t.text.trim() !== "" || (i % 2 === 1 && !!t.draft)));

/** 화면이 갖고 있는 말 */
export interface KeptTurn extends ChatTurn {
  /** 답: 이 질문과 답이 대화에 더한 토큰 수. API가 알려 준 전체에서 앞의 것을 뺀 값이라, 모두 더하면 늘 API가 알려 준 전체가 된다 */
  tokens?: number;
  /** 길어져서 더는 보내지 않는다 */
  out?: boolean;
}

const pairsOf = <T extends KeptTurn>(all: readonly T[]) => {
  const pairs: [T, T][] = [];
  for (let i = 0; i < all.length - 1; i++) if (!all[i].out && all[i].role === "user" && all[i + 1].role === "assistant") pairs.push([all[i], all[i + 1]]);
  return pairs;
};
/** 토큰 수를 모르면 한국어로 치고 한 글자에 하나로 어림한다 (토큰 수를 적기 전의 대화, 이제 물을 질문) */
const tokensOf = (pairs: readonly [KeptTurn, KeptTurn][]) => pairs.reduce((sum, pair) => sum + (pair[1].tokens ?? size(pair)), 0);

/** 지금 쌓인 대화의 토큰 수. API가 알려 준 적이 없으면 null */
export function usedTokens(all: readonly KeptTurn[]): number | null {
  const pairs = pairsOf(all);
  return pairs.at(-1)?.[1].tokens === undefined ? null : tokensOf(pairs);
}

/**
 * 보낼 대화를 고른다. 답을 받지 못한 질문은 빼고, 길면 오래된 것부터 뺀다.
 * kept: 새로 빠진 것에 out을 적은 전체, before: 함께 보내는 지난 대화의 토큰 수, dropped: 길어서 빠진 것이 있는지
 */
export function toSend<T extends KeptTurn>(all: readonly T[]): { turns: ChatTurn[]; kept: T[]; before: number; dropped: boolean } {
  const question = all.at(-1)!;
  const pairs = pairsOf(all);
  const over = (tokens: number) =>
    tokensOf(pairs) + question.text.length > tokens || size(pairs.flat()) + question.text.length > CHAT_LIMITS.conversation || pairs.length * 2 + 1 > CHAT_LIMITS.turns;
  const gone = new Set<T>();
  if (over(CHAT_LIMITS.tokens)) while (pairs.length && over(CHAT_LIMITS.tokensAfterDrop)) pairs.shift()!.forEach((t) => gone.add(t));
  const kept = gone.size ? all.map((t) => (gone.has(t) ? { ...t, out: true } : t)) : [...all];
  return {
    turns: [...pairs.flat(), question].map(({ role, text, about, draft }) => ({ role, text, about, draft: draft && { place: draft.place, text: draft.text } })),
    kept,
    before: tokensOf(pairs),
    dropped: kept.some((t) => t.out),
  };
}

/** refused: Claude가 답하지 않음, cut: 길이 한도에서 끊김, look: 도구를 부름 (책 찾기면 blocks를 붙여 다시 부르고, 미리보기면 화면에 보인다) */
export type ChatEnd = "done" | "cut" | "refused" | "look";

/** Claude가 한 말의 조각. 책을 찾겠다고 하면 받은 그대로 돌려보낸다 */
export type ChatBlock =
  | { type: "text"; text: string }
  | { type: "thinking"; thinking: string; signature: string }
  | { type: "redacted_thinking"; data: string }
  | { type: "fallback"; from: { model: string }; to: { model: string } }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };

/** 답을 받다가 생긴 오류. 글은 그대로 화면에 보인다 */
export class ChatError extends Error {}

const LOST = "답을 받다가 연결이 끊겼어요.";

interface Usage {
  input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  output_tokens?: number | null;
  output_tokens_details?: { thinking_tokens?: number } | null;
}
/** 보낸 것과 답의 토큰 수. 생각한 몫은 다음에 보내지 않으므로 뺀다 */
const count = (u: Usage) => ({
  sent: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
  written: (u.output_tokens ?? 0) - (u.output_tokens_details?.thinking_tokens ?? 0),
});

interface StreamEvent {
  type: string;
  message?: { usage?: Usage };
  usage?: Usage;
  index?: number;
  content_block?: { type: string; [k: string]: unknown };
  delta?: { type?: string; text?: string; thinking?: string; signature?: string; partial_json?: string; stop_reason?: string };
  error?: { type?: string };
}

interface Part {
  block: { type: string; [k: string]: unknown };
  json: string;
}
/** 돌려보낼 조각만, API가 받는 모양으로. 다른 모델이 이어받았으면(fallback) 그 앞에서는 글만 남긴다 (문서의 규칙) */
function toBlocks(parts: Part[]): ChatBlock[] {
  const handed = parts.findLastIndex((p) => p.block.type === "fallback");
  return parts.flatMap(({ block: b, json }, i): ChatBlock[] => {
    if (b.type === "text") return b.text ? [{ type: "text", text: b.text as string }] : [];
    if (b.type === "fallback") return [{ type: "fallback", from: { model: (b.from as { model: string }).model }, to: { model: (b.to as { model: string }).model } }];
    if (i < handed) return [];
    if (b.type === "thinking") return [{ type: "thinking", thinking: (b.thinking as string) ?? "", signature: (b.signature as string) ?? "" }];
    if (b.type === "redacted_thinking") return [{ type: "redacted_thinking", data: b.data as string }];
    if (b.type === "tool_use") return [{ type: "tool_use", id: b.id as string, name: b.name as string, input: JSON.parse(json || "{}") }];
    return [];
  });
}

/** Claude API가 보내는 이벤트(SSE)를 읽는다. 서버는 CPU를 아끼려고 받은 그대로 넘긴다. */
export async function readAnswer(body: ReadableStream<Uint8Array>, on: { text: (more: string) => void; /** 도구를 부르기 시작할 때 */ look?: (tool: string) => void; tokens?: (count: { sent: number; written: number }) => void }): Promise<{ end: ChatEnd; blocks: ChatBlock[] }> {
  const reader = body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>).getReader();
  let rest = "";
  let reason: string | undefined;
  let usage: Usage = {};
  const parts = new Map<number, Part>();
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
      if (event.type === "content_block_start") {
        parts.set(event.index!, { block: event.content_block!, json: "" });
        if (event.content_block!.type === "tool_use") on.look?.(event.content_block!.name as string);
      } else if (event.type === "content_block_delta") {
        const part = parts.get(event.index!);
        const { type, text = "", thinking = "", signature = "", partial_json = "" } = event.delta!;
        if (type === "text_delta") on.text(text);
        if (!part) continue;
        if (type === "text_delta") part.block.text = `${part.block.text ?? ""}${text}`;
        else if (type === "thinking_delta") part.block.thinking = `${part.block.thinking ?? ""}${thinking}`;
        else if (type === "signature_delta") part.block.signature = `${part.block.signature ?? ""}${signature}`;
        else if (type === "input_json_delta") part.json += partial_json;
      }
      else if (event.type === "message_start" || event.type === "message_delta") {
        reason = event.delta?.stop_reason ?? reason;
        const more = event.usage ?? event.message?.usage;
        // 뒤에 온 것이 전체 값이다. 비어 있는 항목은 앞의 것을 쓴다
        if (more) on.tokens?.(count((usage = { ...usage, ...Object.fromEntries(Object.entries(more).filter(([, v]) => v !== null)) })));
      }
      else if (event.type === "error") throw new ChatError(event.error?.type === "overloaded_error" ? "지금 Claude가 붐벼서 답이 끊겼어요. 잠시 뒤 다시 물어보세요." : LOST);
      else if (event.type === "message_stop") {
        const end = reason === "refusal" ? "refused" : reason === "max_tokens" ? "cut" : reason === "tool_use" ? "look" : "done";
        return { end, blocks: end === "look" ? toBlocks([...parts.values()]) : [] };
      }
    }
  }
}
