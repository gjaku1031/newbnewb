"use client";

import { useEffect, useRef, useState } from "react";
import { CHAT_LIMITS, ChatError, readAnswer, toSend, usedTokens, type ChatBlock, type ChatProblem, type ChatEnd, type ChatTurn, type KeptTurn } from "@/lib/chat";
import type { Role } from "@/lib/role";

/** 화면에 보이는 말 하나 */
export interface Message extends KeptTurn {
  /** 질문: 같이 보낸 문제. 다시 물을 때 쓴다 */
  problem?: ChatProblem;
  /** 질문: 답을 받지 못한 까닭 */
  failed?: string;
  /** 답 아래에 붙는 작은 안내 */
  note?: string;
}

/* 대화는 이 기기에만 둔다. 한 브라우저를 둘이 번갈아 써도 섞이지 않게 사람마다 따로 */
const KEEP = 1_000;
const keyOf = (who: Role) => `newb.chat.${who}`;

function load(who: Role): Message[] {
  try {
    const found = JSON.parse(localStorage.getItem(keyOf(who)) ?? "[]") as Message[];
    const last = found.at(-1);
    // 답을 받는 동안 화면을 닫았다
    if (last?.role === "user" && !last.failed) last.failed = "답을 받기 전에 화면이 닫혔어요.";
    return found;
  } catch {
    return [];
  }
}

/** 기기에 남아 있으면 true */
function save(who: Role, messages: Message[]): boolean {
  try {
    if (messages.length) localStorage.setItem(keyOf(who), JSON.stringify(messages.slice(-KEEP)));
    else localStorage.removeItem(keyOf(who));
    return messages.length > 0;
  } catch {
    /* 저장이 막혀 있으면 이번 화면에서만 */
    return false;
  }
}

async function send(messages: ChatTurn[], problem: ChatProblem | undefined, steps: ChatBlock[][], signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
  const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages, problem, steps }), signal }).catch((error: unknown) => {
    if (signal.aborted) throw error;
    throw new ChatError("인터넷에 연결되지 않았어요. 연결을 확인하고 다시 물어보세요.");
  });
  if (res.ok && res.body) return res.body;
  if (res.status === 401) throw new ChatError("로그인이 풀렸어요. 화면을 새로 고쳐 다시 로그인해 주세요.");
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new ChatError(body?.error ?? "답을 받지 못했어요. 잠시 뒤 다시 물어보세요.");
}

/** 대화와 받고 있는 답. 창을 닫아도 답은 계속 받는다. problem: 지금 같이 보는 문제 */
export function useChat(who: Role, problem: ChatProblem | undefined) {
  const [messages, setMessages] = useState(() => load(who));
  /** 받고 있는 답의 글. 받는 중이 아니면 null */
  const [answering, setAnswering] = useState<string | null>(null);
  /** 책을 찾아보는 중 */
  const [looking, setLooking] = useState(false);
  const call = useRef<AbortController | null>(null);
  const saved = useRef(false);

  const clear = () => {
    const running = call.current;
    call.current = null;
    running?.abort();
    setAnswering(null);
    setMessages([]);
  };
  useEffect(() => void (saved.current = save(who, messages)), [who, messages]);
  useEffect(() => () => call.current?.abort(), []);
  // 다른 탭에서 지웠으면 여기서도 지운다. 그대로 두면 다음에 묻거나 답을 받을 때 지운 대화를 다시 적는다
  useEffect(() => {
    const check = () => {
      if (saved.current && localStorage.getItem(keyOf(who)) === null) clear();
    };
    window.addEventListener("storage", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("storage", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [who]);

  const ask = async (before: Message[], question: Message) => {
    const { turns, kept, before: already, dropped } = toSend([...before, question]);
    const all = kept.slice(0, -1);
    const control = new AbortController();
    call.current = control;
    setMessages(kept);
    setAnswering("");
    setLooking(false);
    let text = "";
    let tokens: number | undefined;
    /** 책을 찾은 단계. 이 질문에 답하는 동안만 갖고 있고 기기에 적지 않는다 */
    const steps: ChatBlock[][] = [];
    let frame = 0;
    const fail = (failed: string): Message[] => [...all, { ...question, failed }];
    const answer = (note?: string): Message[] => [...kept, { role: "assistant", text, note, tokens }];
    let next: Message[];
    try {
      // 다음 질문에 다시 보내는 것은 처음에 보낸 것과 답뿐이다. 이어 묻느라 보낸 책 글은 세지 않는다
      let sent: number | undefined;
      let written = 0;
      let end: ChatEnd;
      for (;;) {
        const before = written;
        let fresh = true;
        const step = await readAnswer(await send(turns, question.problem, steps, control.signal), {
          text: (more) => {
            if (fresh && text) text += "\n\n";
            fresh = false;
            text += more;
            // 조각이 잦아도 화면은 한 번 그릴 때 한 번만 바꾼다
            frame ||= requestAnimationFrame(() => {
              frame = 0;
              if (call.current !== control) return;
              setAnswering(text);
              setLooking(false);
            });
          },
          look: () => {
            cancelAnimationFrame(frame);
            frame = 0;
            if (call.current !== control) return;
            setAnswering(text);
            setLooking(true);
          },
          tokens: (count) => {
            sent ??= count.sent;
            written = before + count.written;
            tokens = sent + written - already;
          },
        });
        end = step.end;
        if (end !== "look") break;
        if (steps.length === CHAT_LIMITS.steps) throw new ChatError("책을 찾다가 답을 마치지 못했어요. 다시 물어보세요.");
        steps.push(step.blocks);
      }
      if (end === "refused" || !text.trim()) next = fail("이 질문에는 Claude가 답하지 않았어요. 다르게 물어보세요.");
      else next = answer(end === "cut" ? "답이 길어 여기서 끊겼어요. '이어서'라고 적으면 이어 써요." : dropped ? "대화가 길어 앞부분은 빼고 물었어요." : undefined);
    } catch (error) {
      if (control.signal.aborted) next = text.trim() ? answer("여기서 멈췄어요.") : fail("답을 받기 전에 멈췄어요.");
      else {
        const why = error instanceof ChatError ? error.message : "답을 받지 못했어요. 잠시 뒤 다시 물어보세요.";
        next = text.trim() ? answer(why) : fail(why);
      }
    }
    cancelAnimationFrame(frame);
    // 그사이 대화를 지웠으면 버린다
    if (call.current !== control) return;
    call.current = null;
    setAnswering(null);
    setMessages(next);
  };

  return {
    messages,
    answering,
    looking: looking && answering !== null,
    /** 쌓인 대화의 토큰 수. 아직 모르면 null */
    used: usedTokens(messages),
    ask: (text: string) => void ask(messages, { role: "user", text, about: problem?.id, problem }),
    /** 답을 못 받은 마지막 질문을 다시 묻는다. 그사이 문제를 넘겼어도 물을 때 보던 문제로 묻는다 */
    retry: (now: ChatProblem | null) => {
      const { text, problem: then } = messages.at(-1)!;
      const about = then && then.id === now?.id ? problem : then;
      void ask(messages.slice(0, -1), { role: "user", text, about: about?.id, problem: about });
    },
    stop: () => call.current?.abort(),
    /** 이 기기에서 대화를 모두 지운다. 다른 곳에는 없다 */
    clear,
  };
}
