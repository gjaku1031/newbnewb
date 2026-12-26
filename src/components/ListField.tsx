"use client";

import { useRef } from "react";
import clsx from "clsx";
import { fieldClass } from "./ui";
import { useListText } from "./useListText";

/**
 * 번호 목록과 점 목록을 쓸 수 있는 여러 줄 칸. "1. "이나 "- "로 시작하면 목록이 되고, Tab과 Shift+Tab으로 단계를 바꾼다.
 * value는 화면에 보이는 글이다. 처음 값은 toShown(저장된 글), 저장할 때는 toMarkdown(value)
 */
export function ListField({
  label,
  value,
  onChange,
  onSubmit,
  rows = 5,
  className,
  boxClassName,
  ...rest
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Ctrl/⌘ + Enter */
  onSubmit?: () => void;
  /** 칸을 감싸는 상자 */
  boxClassName?: string;
} & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "onSubmit">) {
  const box = useRef<HTMLTextAreaElement>(null);
  const lists = useListText(box, value, onChange);

  return (
    <div className={clsx("flex flex-col gap-1.5", boxClassName)}>
      <span aria-hidden className="flex min-h-8 items-center text-[15px]">
        {label}
      </span>
      <textarea
        maxLength={4000}
        {...rest}
        ref={box}
        rows={rows}
        aria-label={label}
        value={value}
        onChange={lists.change}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && onSubmit && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onSubmit();
          } else lists.keyDown(e);
        }}
        className={clsx(fieldClass, "resize-none", className)}
      />
    </div>
  );
}
