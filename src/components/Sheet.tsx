"use client";

import clsx from "clsx";
import { X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { isPlainClick, useBackCloses } from "@/lib/trail";
import { IconButton } from "./ui";

/**
 * 화면을 덮는 창의 공통 동작 (Sheet와 Dropdown이 쓴다). 그려지면 열리고, 없어지면 닫힌다.
 * Esc나 바깥, 뒤로 가기를 누르면 onClose. 초점은 창 안에 갇히고, 닫히면 열었던 자리로 돌아간다.
 */
export function Modal({
  onClose,
  returnTo,
  ownsHistory = true,
  className,
  children,
  ...rest
}: {
  onClose: () => void;
  /** 닫힌 뒤 초점이 돌아갈 자리. 없으면 열 때 초점이 있던 곳 (Safari는 눌린 버튼에 초점을 주지 않는다) */
  returnTo?: RefObject<HTMLElement | null>;
  /** 뒤로 가기가 이 창을 닫게 할지. 주소로 열리는 창(항목 상세)은 주소가 이미 그 일을 하므로 끈다 */
  ownsHistory?: boolean;
  className?: string;
  children: ReactNode;
} & Pick<React.AriaAttributes, "aria-label" | "aria-labelledby">) {
  const box = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const pressedOutside = useRef(false);
  const leave = useBackCloses(() => box.current?.close(), ownsHistory);

  useLayoutEffect(() => {
    const dialog = box.current!;
    if (dialog.open) return;
    opener.current = returnTo?.current ?? (document.activeElement as HTMLElement | null);
    dialog.showModal();
    (dialog.querySelector<HTMLElement>("[data-autofocus]") ?? dialog).focus({ preventScroll: true });
  }, [returnTo]);
  // 창이 화면에서 빠진 다음이라야 뒤쪽에 초점을 줄 수 있다
  useEffect(() => () => opener.current?.focus({ preventScroll: true }), []);

  const outside = (e: React.MouseEvent) => {
    if (e.target !== e.currentTarget) return false;
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <dialog
      {...rest}
      ref={box}
      tabIndex={-1}
      className={clsx("m-0 max-w-none border-line-strong text-ink", className)}
      // React는 안쪽 창(시트 안의 드롭다운)이 닫힌 것도 여기로 올려 보낸다
      onClose={(e) => e.target === e.currentTarget && onClose()}
      onPointerDown={(e) => {
        pressedOutside.current = outside(e);
      }}
      onClickCapture={(e) => {
        const link = (e.target as Element).closest("a");
        if (link && isPlainClick(e) && link.href !== window.location.href) leave();
      }}
      onClick={(e) => {
        // 표의 줄이나 카드 안에서 연 창을 눌러도 그 줄을 누른 것이 되지 않게
        e.stopPropagation();
        if (pressedOutside.current && outside(e)) e.currentTarget.close();
      }}
      onKeyDown={(e) => e.key === "Escape" && e.stopPropagation()}
    >
      {children}
    </dialog>
  );
}

/**
 * 시트: 폰에서는 아래에서 올라오고, 넓은 화면에서는 가운데에 뜬다.
 *
 *   {open && <Sheet title="새 항목" onClose={() => setOpen(false)}>…</Sheet>}
 *
 * 열리자마자 글을 쓸 칸에는 data-autofocus를 붙인다. 안에 취소·닫기 버튼이 없으면 closeButton을 켠다.
 */
export function Sheet({ title, onClose, closeButton = false, children }: { title: ReactNode; onClose: () => void; closeButton?: boolean; children: ReactNode }) {
  const id = useId();
  useKeyboardHeight();
  return (
    <Modal
      aria-labelledby={id}
      onClose={onClose}
      className={clsx(
        "fixed w-full overflow-y-auto overscroll-contain bg-surface slide-up",
        "max-md:inset-x-0 max-md:top-auto max-md:bottom-[var(--kb)] max-md:max-h-[min(82dvh,calc(100dvh-var(--kb)))] max-md:rounded-t-3xl max-md:px-5 max-md:pt-5.5 max-md:pb-[max(26px,env(safe-area-inset-bottom))]",
        "md:inset-0 md:m-auto md:h-fit md:max-h-[82dvh] md:w-[min(560px,calc(100vw-48px))] md:rounded-[22px] md:border md:p-6.5",
      )}
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id={id} className="font-serif text-[20px] leading-snug font-medium">
          {title}
        </h2>
        {closeButton && (
          <IconButton label="닫기" onClick={onClose} className="-my-2 -mr-2">
            <X />
          </IconButton>
        )}
      </div>
      {children}
    </Modal>
  );
}

/** 폰 자판이 가린 높이를 --kb에 넣어 시트가 자판 위로 올라오게 한다 */
export function useKeyboardHeight() {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement.style;
    const measure = () => root.setProperty("--kb", `${Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop))}px`);
    measure();
    view.addEventListener("resize", measure);
    view.addEventListener("scroll", measure);
    return () => {
      view.removeEventListener("resize", measure);
      view.removeEventListener("scroll", measure);
      root.removeProperty("--kb");
    };
  }, []);
}
