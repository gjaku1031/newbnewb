"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { Modal, useKeyboardHeight } from "@/components/Sheet";
import { Button, Seg } from "@/components/ui";

/** 업무 창과 일정 창이 함께 쓰는 부품 */

export const dateClass = "block min-h-12 w-full min-w-0 rounded-xl border border-line-strong bg-surface px-3 py-1.5 text-[16px] tabular";

/** 가운데에 뜨는 창. 폰에서는 아래에서 올라온다 */
export function Window({ label, onClose, ownsHistory, children }: { label: string; onClose: () => void; ownsHistory?: boolean; children: React.ReactNode }) {
  useKeyboardHeight();
  return (
    <Modal
      aria-label={label}
      onClose={onClose}
      ownsHistory={ownsHistory}
      className={clsx(
        "fixed w-full overflow-y-auto overscroll-contain bg-surface",
        "max-md:inset-x-0 max-md:top-auto max-md:bottom-[var(--kb)] max-md:max-h-[calc(100dvh-var(--kb)-env(safe-area-inset-top)-12px)] max-md:rounded-t-3xl",
        "md:inset-0 md:m-auto md:h-fit md:max-h-[calc(100dvh-24px)] md:rounded-[20px] md:border",
        "md:w-[min(480px,calc(100vw-24px))]",
      )}
    >
      {children}
    </Modal>
  );
}

/**
 * 두 칸짜리 창: 넓은 화면은 나란히(오른쪽 칸은 왼쪽 높이에 맞추고 안에서 굴린다), 좁으면 위의 탭으로 하나씩.
 * tabs의 순서는 [왼쪽, 오른쪽]. 기준은 900px인데, md(rem)와 단위가 다르면 Tailwind가 순서를 거꾸로 놓아 rem으로 적는다
 */
export function PairWindow({
  label,
  tabs,
  tab,
  onTab,
  onClose,
  ownsHistory,
  onSubmit,
  left,
  right,
}: {
  label: string;
  tabs: [string, string];
  tab: 0 | 1;
  onTab: (tab: 0 | 1) => void;
  onClose: () => void;
  ownsHistory?: boolean;
  onSubmit: () => void;
  left: React.ReactNode;
  right: React.ReactNode;
}) {
  useKeyboardHeight();
  const pane = "min-w-0 flex-col gap-4 p-5 min-[56.25rem]:flex min-[56.25rem]:rounded-[20px] min-[56.25rem]:border min-[56.25rem]:border-line min-[56.25rem]:bg-surface min-[56.25rem]:p-5.5 max-[56.2rem]:pb-[max(20px,env(safe-area-inset-bottom))]";
  return (
    <Modal
      aria-label={label}
      onClose={onClose}
      ownsHistory={ownsHistory}
      className={clsx(
        "fixed w-full overflow-y-auto overscroll-contain bg-surface",
        "max-md:inset-x-0 max-md:top-auto max-md:bottom-[var(--kb)] max-md:max-h-[calc(100dvh-var(--kb)-env(safe-area-inset-top)-12px)] max-md:rounded-t-3xl",
        "md:inset-0 md:m-auto md:h-fit md:max-h-[calc(100dvh-24px)] md:w-[min(560px,calc(100vw-24px))] md:rounded-[20px] md:border",
        "min-[56.25rem]:w-[min(1040px,calc(100vw-24px))] min-[56.25rem]:rounded-none min-[56.25rem]:border-0 min-[56.25rem]:bg-transparent",
      )}
    >
      <form
        className="grid min-[56.25rem]:grid-cols-2 min-[56.25rem]:gap-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <div className="sticky top-0 z-10 bg-surface px-5 pt-4 min-[56.25rem]:hidden">
          <Seg<0 | 1> label="보기" value={tab} options={[[0, tabs[0]], [1, tabs[1]]]} onChange={onTab} className="w-full" />
        </div>
        <div className={clsx(pane, tab === 0 ? "flex" : "hidden", "min-[56.25rem]:min-h-[min(700px,calc(100dvh-24px))]")}>{left}</div>
        <div className={clsx(pane, tab === 1 ? "flex max-[56.2rem]:min-h-[min(560px,70dvh)]" : "hidden", "min-[56.25rem]:h-0 min-[56.25rem]:min-h-full")}>{right}</div>
      </form>
    </Modal>
  );
}

export function Field({ label, right, children }: { label: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-h-8 items-center justify-between gap-2 text-[15px]">
        <span aria-hidden>{label}</span>
        {right}
      </div>
      {children}
    </div>
  );
}

/** 한 번 누르면 '정말 지우기'로 바뀌고, 다시 누르면 지운다 */
export function DeleteButton({ onDelete }: { onDelete: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 3000);
    return () => window.clearTimeout(t);
  }, [armed]);
  return (
    <Button variant="ghost" onClick={() => (armed ? onDelete() : setArmed(true))} className={clsx("mr-auto text-danger!", armed && "bg-danger-soft font-semibold")}>
      {armed ? "정말 지우기" : "지우기"}
    </Button>
  );
}
