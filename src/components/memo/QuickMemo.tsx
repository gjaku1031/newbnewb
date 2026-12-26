"use client";

import { useEffect, useRef, useState } from "react";
import { NotebookPen, X } from "lucide-react";
import { ListField } from "@/components/ListField";
import { Sheet } from "@/components/Sheet";
import { toast } from "@/components/Toast";
import { Button, IconButton } from "@/components/ui";
import { usePhone } from "@/components/usePhone";
import { toMarkdown } from "@/lib/listText";
import { useRunnerNotice } from "./MemoNotice";
import { addMemo } from "./store";

function Composer({ onSaved }: { onSaved: () => void }) {
  const [text, setText] = useState("");
  const save = () => {
    const t = toMarkdown(text).trim();
    if (!t) return;
    addMemo(t);
    onSaved();
  };
  return (
    <div className="flex flex-col gap-2.5">
      <ListField label="메모" value={text} onChange={setText} onSubmit={save} rows={4} placeholder="대충 적어 두면 Claude가 업무, 일정, 위키로 나눠 정리해요" autoFocus data-autofocus />
      <div className="flex items-center justify-end gap-3">
        <span className="mr-auto text-[14px] text-muted max-md:hidden">Ctrl + Enter</span>
        <Button variant="primary" onClick={save} disabled={!text.trim()} className="max-md:w-full">
          메모
        </Button>
      </div>
    </div>
  );
}

/** 오른쪽 아래 빠른 메모 버튼. 메모는 여기서만 적는다. 폰은 시트로, 넓은 화면은 뒤 화면을 계속 보면서 쓰게 버튼 위에 작은 창으로 연다 */
export function QuickMemo() {
  const [open, setOpen] = useState(false);
  const phone = usePhone();
  const { working } = useRunnerNotice();
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  const floating = open && !phone;

  useEffect(() => {
    if (!floating) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [floating]);

  const composer = (
    <Composer
      onSaved={() => {
        close();
        toast(working ? "메모 저장 · Claude 정리 중" : "메모 저장 · 나중에 정리돼요", { label: "보기", href: "/memos" });
      }}
    />
  );

  return (
    <>
      {open && phone && (
        <Sheet title="빠른 메모" onClose={close} closeButton>
          {composer}
        </Sheet>
      )}
      {floating && (
        <div role="dialog" aria-label="빠른 메모" className="fixed right-7 bottom-24 z-30 w-[400px] rounded-[22px] border border-line-strong bg-surface p-6.5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-serif text-[20px] leading-snug font-medium">빠른 메모</h2>
            <IconButton label="닫기" onClick={close} className="-my-2 -mr-2">
              <X />
            </IconButton>
          </div>
          {composer}
        </div>
      )}
      <button
        ref={button}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-label="빠른 메모"
        aria-expanded={open}
        title="빠른 메모"
        className="fixed right-4 bottom-[calc(84px+env(safe-area-inset-bottom))] z-20 grid size-14 place-items-center rounded-[18px] bg-btn text-on-btn md:right-7 md:bottom-7"
      >
        <NotebookPen className="size-5" strokeWidth={1.6} />
      </button>
    </>
  );
}
