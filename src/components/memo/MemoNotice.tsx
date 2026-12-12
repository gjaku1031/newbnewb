"use client";

import clsx from "clsx";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { buttonClass, Note } from "@/components/ui";
import { useClaudeEnabled } from "@/components/workspace/hooks";

/**
 * 지금 메모를 정리할 수 없는 까닭. 정리할 수 있으면 null.
 * 메모 화면과 빠른 메모의 문구는 모두 여기서 나온다 (기준이 바뀌면 이 함수만 바꾼다).
 */
export function useMemoBlock(): { title: string; text: string; href: string } | null {
  if (useClaudeEnabled()) return null;
  return { title: "Claude API 키가 없어요", text: "메모는 저장되지만 정리되지 않아요. 키를 넣은 뒤 ‘다시 정리’를 누르세요.", href: "/settings#ai" };
}

export function MemoNotice() {
  const block = useMemoBlock();
  if (!block) return null;
  return (
    <Note
      role="status"
      tone="warn"
      icon={TriangleAlert}
      title={block.title}
      right={
        <Link href={block.href} className={clsx(buttonClass({ variant: "ghost", size: "sm" }), "-my-2 -mr-2")}>
          설정 보기
        </Link>
      }
    >
      <p>{block.text}</p>
    </Note>
  );
}
