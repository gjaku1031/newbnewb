"use client";

import clsx from "clsx";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { setFeedback } from "./actions";

const VOTES = [
  ["up", "맞았어요", ThumbsUp, "border-transparent bg-ok-soft text-ok"],
  ["down", "틀렸어요", ThumbsDown, "border-transparent bg-danger-soft text-danger"],
] as const;

export function FeedbackBar({ questionId, value }: { questionId: string; value?: "up" | "down" }) {
  return (
    <div role="group" aria-label="이 판정이 맞았나요?" className="flex flex-wrap items-center gap-2.5">
      <span className="mr-1">이 판정이 맞았나요?</span>
      {VOTES.map(([vote, label, Icon, on]) => (
        <button
          key={vote}
          type="button"
          aria-label={label}
          title={label}
          aria-pressed={value === vote}
          onClick={() => setFeedback(questionId, value === vote ? undefined : vote)}
          className={clsx("grid size-11 place-items-center rounded-xl border", value === vote ? on : "border-line-strong bg-surface text-muted hover:bg-sunken hover:text-ink")}
        >
          <Icon aria-hidden className="size-5" strokeWidth={1.6} />
        </button>
      ))}
    </div>
  );
}
