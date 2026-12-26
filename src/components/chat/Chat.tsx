"use client";

import clsx from "clsx";
import { MessageCircle } from "lucide-react";
import { createContext, useContext, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Modal, useKeyboardHeight } from "@/components/Sheet";
import { usePhone } from "@/components/usePhone";
import type { ChatSeen } from "@/lib/chat";
import type { Role } from "@/lib/role";
import { WorkChat } from "./WorkChat";
import "./chat.css";

/**
 * 오른쪽 아래 동그란 버튼과 채팅 창. 이 서버의 Claude Code 세션과 이야기한다 (서버: src/chatd).
 * 폰은 아래에서 올라오는 시트, 넓은 화면은 뒤 화면을 계속 보면서 쓰는 작은 창.
 * 업무 화면은 newb-newb 폴더를 읽는 세션, 공부 화면은 지금 보는 문제나 노트를 같이 보는 세션이다.
 */

const ToggleContext = createContext<{ open: boolean; toggle: () => void; look: (seen: ChatSeen | null) => void } | null>(null);

/** 지금 화면에 떠 있는 문제나 노트를 챗봇에 알린다. 바뀔 때만 새로 만든 값을 넘긴다 (useMemo) */
export function useSeen(seen: ChatSeen | null) {
  const look = useContext(ToggleContext)?.look;
  useEffect(() => {
    if (!look || !seen) return;
    look(seen);
    return () => look(null);
  }, [look, seen]);
}

/** placed: 화면이 직접 자리를 잡아 줄 때 (문제 풀기, 노트의 주석 칸). 그동안 오른쪽 아래의 버튼은 숨는다 */
export function ChatButton({ placed, beside }: { placed?: boolean; beside?: boolean }) {
  const chat = useContext(ToggleContext);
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

/** beside: 업무 화면. 빠른 메모 버튼 옆에 선다. 주인의 Claude 구독으로 돌아 주인에게만 보인다 */
export function Chat({ who, beside, children }: { who: Role; beside: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  /** 화면에 떠 있는 문제나 노트 */
  const [seen, look] = useState<ChatSeen | null>(null);
  const phone = usePhone();
  const title = useId();
  const value = useMemo(() => (who === "owner" ? { open, toggle: () => setOpen((v) => !v), look } : null), [who, open]);
  const close = () => {
    setOpen(false);
    // 폰의 시트는 스스로 초점을 돌려준다
    if (!phone) [...document.querySelectorAll<HTMLElement>("[data-chat-button]")].find((b) => b.offsetParent || b.getClientRects().length)?.focus({ preventScroll: true });
  };
  const space = beside ? "work" : "study";
  const inside = <WorkChat key={space} space={space} seen={seen} title={title} phone={phone} onClose={close} />;

  return (
    <ToggleContext value={value}>
      {children}
      <ChatButton beside={beside} />
      {value &&
        open &&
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
