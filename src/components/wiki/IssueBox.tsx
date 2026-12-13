"use client";

import { useState } from "react";
import { Check, Clock, Info, TriangleAlert, Unlink } from "lucide-react";
import { Button, Note } from "@/components/ui";
import type { WikiPage } from "@/lib/types";

type Issue = NonNullable<WikiPage["issues"]>[number];

const meta = {
  conflict: { title: "근거가 서로 달라요", icon: TriangleAlert, tone: "danger" },
  stale: { title: "오래된 내용일 수 있어요", icon: Clock, tone: "warn" },
  orphan: { title: "다른 페이지와 연결이 없어요", icon: Unlink, tone: "warn" },
} as const;

export function IssueBox({ issue }: { issue: Issue }) {
  const [resolved, setResolved] = useState<null | "ok" | "edit">(null);
  const { title, icon, tone } = meta[issue.kind];

  if (resolved)
    return (
      <p role="status" className="flex items-start gap-2.5 rounded-btn bg-sunken px-4.5 py-4 text-muted">
        <Info aria-hidden className="mt-0.5 size-5 shrink-0" strokeWidth={1.6} />
        {resolved === "ok" ? "지금 화면에서만 숨겼어요. 저장되지 않아 다시 열면 또 보여요." : "수정 요청은 저장되지 않아요. 고칠 내용은 이 문서에 주석으로 남겨 주세요."}
      </p>
    );

  return (
    <Note tone={tone} icon={icon} title={title}>
      <p>{issue.message}</p>
      {issue.kind === "conflict" && (
        <div className="flex flex-wrap gap-2.5">
          <Button size="sm" onClick={() => setResolved("ok")}>
            <Check /> 확인했어요
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setResolved("edit")}>
            수정할게요
          </Button>
        </div>
      )}
    </Note>
  );
}
