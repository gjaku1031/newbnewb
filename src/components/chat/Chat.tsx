"use client";

import clsx from "clsx";
import { ArrowUp, BookOpen, MessageCircle, Plus, RotateCcw, Square, Trash2, X } from "lucide-react";
import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Modal, useKeyboardHeight } from "@/components/Sheet";
import { Button, fieldClass, IconButton } from "@/components/ui";
import { usePhone } from "@/components/usePhone";
import { CHAT_LIMITS, type ChatProblem } from "@/lib/chat";
import type { Role } from "@/lib/role";
import { roundOf } from "@/modules/study/logic";
import { Answer } from "./Answer";
import { useChat, type Message } from "./useChat";
import "./chat.css";

/**
 * 말풍선 챗봇: 오른쪽 아래 동그란 버튼과 대화창. 아무 질문이나 받는다 (서버: src/worker/chat.ts).
 * 폰은 아래에서 올라오는 시트, 넓은 화면은 뒤 화면을 계속 보면서 쓰는 작은 창. 창에 적은 글과, 공부 화면에서는 지금 보는 문제를 보낸다.
 */

const ToggleContext = createContext<{ open: boolean; toggle: () => void; look: (problem: ChatProblem | null) => void } | null>(null);

/** placed: 화면이 직접 자리를 잡아 줄 때 (문제 풀기). 그동안 오른쪽 아래의 버튼은 숨는다. problem: 그 화면에서 보는 문제 */
export function ChatButton({ placed, beside, problem }: { placed?: boolean; beside?: boolean; problem?: ChatProblem }) {
  const chat = useContext(ToggleContext);
  const look = chat?.look;
  const seen = problem && JSON.stringify(problem);
  useEffect(() => {
    if (!look || !seen) return;
    look(JSON.parse(seen));
    return () => look(null);
  }, [look, seen]);
  if (!chat) return null;
  return (
    <button
      type="button"
      data-chat-button
      onClick={chat.toggle}
      aria-label="Claude에게 묻기"
      aria-expanded={chat.open}
      title="Claude에게 묻기"
      className={clsx("chat-button grid size-14 place-items-center rounded-full border border-line-strong bg-surface text-accent-ink", placed && "placed", beside && "beside")}
    >
      <MessageCircle aria-hidden className="size-6" strokeWidth={1.6} />
    </button>
  );
}

/** beside: 빠른 메모 버튼이 있는 화면이라 그 옆에 선다 */
export function Chat({ who, beside, children }: { who: Role; beside: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  /** 화면에 떠 있는 문제와, 사용자가 같이 보지 않겠다고 뺀 문제의 번호 */
  const [problem, look] = useState<ChatProblem | null>(null);
  const [without, setWithout] = useState<string | null>(null);
  const together = problem !== null && problem.id !== without;
  const chat = useChat(who, together ? problem : undefined);
  /** 쓰다가 창을 닫아도 남게 여기에 둔다 */
  const [draft, setDraft] = useState("");
  const phone = usePhone();
  const title = useId();
  const value = useMemo(() => ({ open, toggle: () => setOpen((v) => !v), look }), [open]);
  const close = () => {
    setOpen(false);
    // 폰의 시트는 스스로 초점을 돌려준다
    if (!phone) [...document.querySelectorAll<HTMLElement>("[data-chat-button]")].find((b) => b.offsetParent || b.getClientRects().length)?.focus({ preventScroll: true });
  };

  const inside = (
    <>
      <header className="flex items-center gap-1 pb-2">
        <h2 id={title} className="font-serif text-[20px] leading-snug font-medium">
          Claude에게 묻기
        </h2>
        {/* 바로 지우므로 닫기와 떨어뜨려 제목 옆에 둔다 */}
        {chat.messages.length > 0 && (
          <IconButton label="대화 지우기" title="대화 지우기" onClick={chat.clear}>
            <Trash2 />
          </IconButton>
        )}
        <span className="flex-1" />
        {chat.used !== null && <Used tokens={chat.used} />}
        <IconButton label="닫기" onClick={close} className="-mr-2">
          <X />
        </IconButton>
      </header>
      <Messages chat={chat} problem={problem} />
      {problem && <Together problem={problem} on={together} onChange={(on) => setWithout(on ? null : problem.id)} />}
      <Composer text={draft} setText={setDraft} answering={chat.answering !== null} phone={phone} onAsk={chat.ask} onStop={chat.stop} />
    </>
  );

  return (
    <ToggleContext value={value}>
      {children}
      <ChatButton beside={beside} />
      {open &&
        (phone ? (
          <PhoneSheet title={title} onClose={close}>
            {inside}
          </PhoneSheet>
        ) : (
          <Window title={title} onClose={close}>
            {inside}
          </Window>
        ))}
    </ToggleContext>
  );
}

/** 공용 Sheet와 같은 모양이되, 높이가 정해져 있고 대화만 따로 움직인다 */
function PhoneSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useKeyboardHeight();
  return (
    <Modal
      aria-labelledby={title}
      onClose={onClose}
      className="fixed inset-x-0 top-auto bottom-[var(--kb)] h-[min(82dvh,calc(100dvh-var(--kb)-12px))] max-h-none w-full overflow-hidden rounded-t-3xl bg-surface slide-up"
    >
      <div className="flex h-full flex-col px-5 pt-4 pb-[max(14px,env(safe-area-inset-bottom))]">{children}</div>
    </Modal>
  );
}

function Window({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useKeyboardHeight();
  return (
    <div
      role="dialog"
      aria-labelledby={title}
      className="chat-window flex flex-col rounded-[22px] border border-line-strong bg-surface px-5 pt-4 pb-4"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        // 함께 열려 있는 빠른 메모는 닫지 않는다
        e.stopPropagation();
        onClose();
      }}
    >
      {children}
    </div>
  );
}

/** 쌓인 대화의 양. 색이 바뀌면 지울 때가 된 것이다 */
function Used({ tokens }: { tokens: number }) {
  const { orange, red, tokens: most } = CHAT_LIMITS;
  const short = tokens < 10_000 ? tokens.toLocaleString() : `${(tokens / 10_000).toFixed(1).replace(".0", "")}만`;
  return (
    <p data-level={tokens > red ? "red" : tokens > orange ? "orange" : undefined} title={`지금까지 쌓인 대화. ${most / 10_000}만 토큰까지 쌓여요`} className="chat-used">
      {short} 토큰
    </p>
  );
}

/** 지금 보는 문제를 같이 보내는지 */
function Together({ problem, on, onChange }: { problem: ChatProblem; on: boolean; onChange: (on: boolean) => void }) {
  const name = `${roundOf(problem.id)} 문제`;
  if (!on)
    return (
      <Button size="sm" onClick={() => onChange(true)} className="mt-1 self-start">
        <Plus aria-hidden />
        {name} 같이 보기
      </Button>
    );
  return (
    <div className="mt-1 flex items-center gap-2 rounded-xl bg-accent-soft pl-3 text-[15px]">
      <BookOpen aria-hidden className="size-4 shrink-0 text-accent-ink" strokeWidth={1.6} />
      <p role="status" className="min-w-0 flex-1 py-2 leading-snug">
        {name}를 같이 봐요
        {problem.picked === null && <span className="block text-[14px] text-muted">정답은 확인한 뒤에 같이 봐요</span>}
      </p>
      <IconButton label={`${name} 빼기`} title="이 문제 빼기" onClick={() => onChange(false)}>
        <X />
      </IconButton>
    </div>
  );
}

function Messages({ chat, problem }: { chat: ReturnType<typeof useChat>; problem: ChatProblem | null }) {
  const { messages, answering, looking, retry } = chat;
  const box = useRef<HTMLDivElement>(null);
  /** 맨 아래를 보고 있을 때만 새 글을 따라 내려간다 */
  const following = useRef(true);
  const count = messages.length;

  useLayoutEffect(() => {
    following.current = true;
  }, [count]);
  useLayoutEffect(() => {
    if (following.current) box.current!.scrollTop = box.current!.scrollHeight;
  }, [count, answering, looking]);

  return (
    <div
      ref={box}
      role="log"
      aria-label="대화"
      aria-busy={answering !== null}
      tabIndex={0}
      onScroll={(e) => {
        const el = e.currentTarget;
        following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}
      className="-mx-5 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-3 -outline-offset-2"
    >
      {count === 0 && <p className="text-muted">무엇이든 물어보세요. 여기에 적은 글{problem && "과 지금 보는 문제"}만 Claude에게 가고, 대화는 이 기기에만 남아요.</p>}
      {messages.map((m, i) => (
        <MessageView key={i} message={m} onRetry={i === count - 1 && answering === null ? () => retry(problem) : undefined} />
      ))}
      {answering && <Answer text={answering} />}
      {(looking || answering === "") && <p className="text-muted">{looking ? "책을 찾아보는 중" : "답을 쓰는 중"}</p>}
    </div>
  );
}

function MessageView({ message: { role, text, about, failed, note }, onRetry }: { message: Message; onRetry?: () => void }) {
  if (role === "assistant")
    return (
      <div className="flex flex-col gap-2">
        <Answer text={text} />
        {note && <p className="text-[14px] text-muted">{note}</p>}
      </div>
    );
  return (
    <div className="flex flex-col items-end gap-2">
      {about && <p className="-mb-1 text-[14px] text-muted">{roundOf(about)} 문제</p>}
      <p className="max-w-[88%] rounded-2xl bg-sunken px-4 py-2.5 whitespace-pre-wrap">{text}</p>
      {failed && (
        <div role="alert" className="flex flex-col items-end gap-2 text-[15px] text-danger">
          <p>{failed}</p>
          {onRetry && (
            <Button size="sm" onClick={onRetry}>
              <RotateCcw aria-hidden />
              다시 묻기
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function Composer({ text, setText, answering, phone, onAsk, onStop }: { text: string; setText: (text: string) => void; answering: boolean; phone: boolean; onAsk: (text: string) => void; onStop: () => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const ready = text.trim() !== "" && !answering;
  const ask = () => {
    if (!ready) return;
    onAsk(text.trim());
    setText("");
    field.current?.focus();
  };
  // 폰은 시트가 초점을 준다 (data-autofocus)
  useEffect(() => {
    if (!phone) field.current?.focus({ preventScroll: true });
  }, [phone]);
  const left = CHAT_LIMITS.question - text.length;

  return (
    <div className="pt-2">
      {left < 300 && <p className="pb-1 text-right text-[14px] text-muted">{left}자 더 쓸 수 있어요</p>}
      <div className="flex items-end gap-2">
        <textarea
          ref={field}
          data-autofocus
          rows={1}
          value={text}
          maxLength={CHAT_LIMITS.question}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // 한글을 조합하는 중의 Enter는 글자를 마치는 것이다 (Safari는 keyCode 229). 폰에서는 줄바꿈
            if (e.key !== "Enter" || e.shiftKey || phone || e.nativeEvent.isComposing || e.keyCode === 229) return;
            e.preventDefault();
            ask();
          }}
          aria-label="질문"
          placeholder="질문 적기"
          className={clsx(fieldClass, "field-sizing-content max-h-40 min-w-0 flex-1 resize-none")}
        />
        {answering ? (
          <button type="button" aria-label="멈추기" title="멈추기" onClick={onStop} className="grid size-12 shrink-0 place-items-center rounded-full bg-btn text-on-btn">
            <Square aria-hidden className="size-4 fill-current" />
          </button>
        ) : (
          <button type="button" aria-label="보내기" title="보내기" onClick={ask} disabled={!ready} className="grid size-12 shrink-0 place-items-center rounded-full bg-btn text-on-btn disabled:bg-sunken disabled:text-muted">
            <ArrowUp aria-hidden className="size-5" strokeWidth={1.8} />
          </button>
        )}
      </div>
    </div>
  );
}
