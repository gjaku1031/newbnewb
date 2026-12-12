"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

interface Message {
  text: string;
  /** 되돌리기 같은 버튼이나 '보기' 같은 링크 하나 */
  action?: { label: string } & ({ onClick: () => void } | { href: string });
}

let now: Message | null = null;
let timer = 0;
const watchers = new Set<() => void>();
const set = (message: Message | null) => {
  now = message;
  watchers.forEach((f) => f());
};

/** 아래에 잠깐 뜨는 알림. 되돌리기가 있으면 조금 더 오래 남는다 */
export function toast(text: string, action?: Message["action"]) {
  window.clearTimeout(timer);
  set({ text, action });
  timer = window.setTimeout(() => set(null), action ? 5000 : 2800);
}

const watch = (f: () => void) => {
  watchers.add(f);
  return () => void watchers.delete(f);
};

/** toast()가 뜨는 자리. 화면에 하나만 둔다 */
export function Toaster() {
  const message = useSyncExternalStore(
    watch,
    () => now,
    () => null,
  );
  const link = "inline-flex min-h-10 shrink-0 items-center px-2.5 underline underline-offset-4";
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(88px+env(safe-area-inset-bottom))] z-40 flex justify-center px-13 md:bottom-9">
      {message && (
        <div className="pointer-events-auto flex min-h-12 items-center gap-2 rounded-btn bg-btn py-2 pr-2.5 pl-4.5 text-[15px] text-on-btn">
          {message.text}
          {message.action &&
            ("href" in message.action ? (
              <Link href={message.action.href} onClick={() => set(null)} className={link}>
                {message.action.label}
              </Link>
            ) : (
              <button
                type="button"
                className={link}
                onClick={() => {
                  const { action } = message;
                  set(null);
                  if (action && "onClick" in action) action.onClick();
                }}
              >
                {message.action.label}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
