"use client";

import { useLayoutEffect, useRef, type ChangeEvent, type KeyboardEvent, type RefObject } from "react";
import { afterBreak, eraseMark, shift, startsItem, tidy, type Edit } from "@/lib/listText";

/** 여러 줄 칸에서 번호 목록과 점 목록을 쓰게 한다: 줄을 바꾸면 이어지고, Tab과 Shift+Tab으로 단계를 바꾼다 */
export function useListText(box: RefObject<HTMLTextAreaElement | null>, value: string, onChange: (value: string) => void) {
  /** 글을 바꾼 뒤 커서를 둘 자리 */
  const caret = useRef<Edit | null>(null);

  // 되돌리기(Ctrl+Z)가 끊기지 않게, 바뀐 곳만 사람이 친 것처럼 넣는다
  const write = (next: Edit | null) => {
    const el = box.current!;
    if (!next) return false;
    const old = el.value;
    if (old !== next.value) {
      let head = 0;
      let tail = 0;
      while (head < old.length && old[head] === next.value[head]) head++;
      while (tail < old.length - head && tail < next.value.length - head && old.at(-1 - tail) === next.value.at(-1 - tail)) tail++;
      caret.current = next;
      el.setSelectionRange(head, old.length - tail);
      const middle = next.value.slice(head, next.value.length - tail);
      const done = middle ? document.execCommand("insertText", false, middle) : document.execCommand("delete");
      if (!done || el.value !== next.value) onChange(next.value);
    }
    el.setSelectionRange(next.start, next.end);
    return true;
  };
  useLayoutEffect(() => {
    const at = caret.current;
    if (!at || box.current!.value !== at.value) return;
    caret.current = null;
    if (document.activeElement === box.current) box.current!.setSelectionRange(at.start, at.end);
  }, [box, value]);

  const now = (): Edit => ({ value: box.current!.value, start: box.current!.selectionStart, end: box.current!.selectionEnd });
  return {
    change(e: ChangeEvent<HTMLTextAreaElement>) {
      const { inputType: kind, data: typed } = e.nativeEvent as InputEvent;
      onChange(e.target.value);
      // 우리가 넣은 글이 다시 들어온 것
      if (caret.current) return;
      if (kind === "insertFromPaste" || (typed === " " && startsItem(now()))) write(tidy(now()));
      else if (kind === "insertLineBreak" || kind === "insertParagraph" || typed === "\n") write(afterBreak(now()));
    },
    keyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Tab" && !e.ctrlKey && !e.altKey) {
        if (write(shift(now(), e.shiftKey ? -1 : 1))) e.preventDefault();
      } else if (e.key === "Backspace" && write(eraseMark(now()))) e.preventDefault();
    },
  };
}
