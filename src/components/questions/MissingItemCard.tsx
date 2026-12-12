"use client";

import { useId, useState } from "react";
import clsx from "clsx";
import { Check, CircleCheck, CircleQuestionMark, FileSearch, UserRound } from "lucide-react";
import { CopyButton } from "@/components/CopyButton";
import { Button, Card, fieldClass, Pill, smallClass } from "@/components/ui";
import type { MissingItem } from "@/lib/types";
import { answerMissing } from "./actions";

const kindMeta = {
  ask_person: ["사람에게 묻기", UserRound],
  find_document: ["문서 찾기", FileSearch],
  clarify_question: ["질문 다듬기", CircleQuestionMark],
} as const;

export function MissingItemCard({ questionId, item, index }: { questionId: string; item: MissingItem; index: number }) {
  const [draft, setDraft] = useState("");
  const field = useId();
  const [label, KindIcon] = kindMeta[item.kind];
  const Icon = item.done ? CircleCheck : KindIcon;

  return (
    <Card as="article" className="flex flex-col gap-3 px-5 py-4.5">
      <div>
        <p className="mb-1 flex flex-wrap items-center gap-2 text-[14px] text-muted">
          <Icon aria-hidden className={clsx("size-[18px]", item.done && "text-ok")} strokeWidth={1.6} />
          {[label, item.target].filter(Boolean).join(" · ")}
          {item.done && <Pill tone="ok">완료</Pill>}
        </p>
        <p className="font-medium">{item.what}</p>
      </div>

      {item.suggestedScript && (
        <div className="rounded-xl bg-sunken px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className={smallClass}>이렇게 물어보세요</span>
            <CopyButton text={item.suggestedScript} variant="ghost" />
          </div>
          <p>“{item.suggestedScript}”</p>
        </div>
      )}

      {item.answer ? (
        <div className="rounded-xl bg-ok-soft px-4 py-3">
          <p className="text-[14px] font-semibold text-ok">받아온 답</p>
          <p className="whitespace-pre-wrap">{item.answer}</p>
          <p className={clsx(smallClass, "mt-1")}>이 질문 기록에 저장했어요. 위키에는 반영하지 않았어요.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <label className={smallClass} htmlFor={field}>
            알아온 답 입력
          </label>
          <textarea
            id={field}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={3}
            placeholder={item.kind === "find_document" ? "찾은 문서 내용이나 위치를 적거나, 위키에 문서를 올려주세요" : "들은 답을 그대로 적어주세요. 말투 그대로도 괜찮아요"}
            className={clsx(fieldClass, "resize-y")}
          />
          <Button size="sm" variant="primary" disabled={!draft.trim()} onClick={() => answerMissing(questionId, index, draft)} className="self-end">
            <Check /> 답 저장
          </Button>
        </div>
      )}
    </Card>
  );
}
