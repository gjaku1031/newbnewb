"use client";

import { TriangleAlert } from "lucide-react";
import { Note } from "@/components/ui";
import { useWorkspace } from "@/components/workspace/store";
import { runnerNotice } from "@/lib/runnerNotice";

/** Claude 작업 실행기가 지금 메모를 정리할 수 있는지와 그 안내 (문구는 lib/runnerNotice.ts) */
export const useRunnerNotice = () => runnerNotice(useWorkspace((s) => s.runner));

export function MemoNotice() {
  const { text } = useRunnerNotice();
  if (!text) return null;
  return (
    <Note role="status" tone="warn">
      <p className="flex gap-2.5">
        <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-warn" strokeWidth={1.6} />
        <span className="min-w-0">{text}</span>
      </p>
    </Note>
  );
}
