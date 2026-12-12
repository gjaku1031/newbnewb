"use client";

import { useState } from "react";
import clsx from "clsx";
import type { PageContent } from "@/lib/wikiTypes";
import { collapse, diffLines, diffStats, type DiffLine } from "@/lib/diff";

/** "+1 −1" */
export function diffCount(before: PageContent, after: PageContent) {
  const { add, del } = diffStats(diffLines(before.body, after.body));
  return `+${add} −${del}`;
}

/** 바뀐 줄만 펼쳐 보인다: 삭제(빨강) / 추가(초록), 그대로인 줄은 접는다 */
export function DiffView({ before, after }: { before: PageContent; after: PageContent }) {
  const lines = diffLines(before.body, after.body);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const rows = collapse(lines, 1);
  const unchanged = lines.every((l) => l.type === "same");

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface text-[15px]">
      {(["title", "summary"] as const).map(
        (k) =>
          before[k] !== after[k] && (
            <div key={k} className="border-b border-line pt-2">
              <p className="px-2.5 pb-1 text-[14px] text-muted">{k === "title" ? "제목" : "요약"}</p>
              {before[k] && <Line type="del" text={before[k]} />}
              <Line type="add" text={after[k]} />
            </div>
          ),
      )}
      {unchanged && <p className="px-3.5 py-2.5 text-muted">본문 변경 없음</p>}
      {!unchanged &&
        rows.map((row, i) =>
          row.type !== "skip" ? (
            <Line key={i} type={row.type} text={row.text} />
          ) : open.has(row.from) ? (
            lines.slice(row.from, row.from + row.count).map((l, k) => <Line key={`${i}-${k}`} type="same" text={l.text} />)
          ) : (
            <button key={i} type="button" onClick={() => setOpen((s) => new Set(s).add(row.from))} className="block min-h-11 w-full text-center text-muted -outline-offset-2 hover:bg-sunken">
              그대로인 {row.count}줄 보기
            </button>
          ),
        )}
    </div>
  );
}

function Line({ type, text }: { type: DiffLine["type"]; text: string }) {
  return (
    <div className={clsx("grid min-h-8 grid-cols-[26px_minmax(0,1fr)] px-2.5 py-1", type === "add" && "bg-ok-soft", type === "del" && "bg-danger-soft")}>
      <span aria-hidden className={clsx("font-bold select-none", type === "add" ? "text-ok" : "text-danger")}>
        {type === "add" ? "+" : type === "del" ? "−" : ""}
      </span>
      <span className="whitespace-pre-wrap">
        {type !== "same" && <span className="sr-only">{type === "add" ? "추가: " : "삭제: "}</span>}
        {text || " "}
      </span>
    </div>
  );
}
