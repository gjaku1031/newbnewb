"use client";

import clsx from "clsx";
import { Button, smallClass } from "@/components/ui";
import { useWikiPages } from "@/components/workspace/hooks";
import { useWiki } from "@/components/workspace/store";
import { Markdown } from "@/lib/markdown";
import { changes, reflected, type WikiDraft } from "@/lib/wikiDraft";

/* 업무 가이드의 채팅과 업무 채팅이 함께 쓰는 조각 */

/** 위키 초안. 달라지는 줄에 색을 넣는다. onSplit: 고칠 글이 다른 업무의 글일 때 */
export function WikiPart({ wiki, open, disabled, onSplit, children }: { wiki: WikiDraft; open: boolean; disabled?: boolean; onSplit?: (text: string) => void; children?: React.ReactNode }) {
  const old = useWikiPages().find((p) => p.slug === wiki.slug);
  const comments = useWiki().comments;
  const { fresh, gone } = old ? changes(old.body, wiki.body) : { fresh: undefined, gone: [] };
  const notes = reflected(wiki, comments).length;
  return (
    <section aria-label="위키 초안" className="flex flex-col gap-1 rounded-2xl border border-line-strong p-4">
      <div className="flex items-center gap-2">
        <p className={clsx(smallClass, "min-w-0 flex-1")}>{old ? `위키 ‘${old.title}’ 글${onSplit ? "도" : "을"} 고쳐요` : "위키에 새 글을 만들어요"}</p>
        {old && onSplit && (
          <Button size="sm" disabled={disabled} onClick={() => onSplit(`‘${old.title}’와는 다른 업무예요. 새 글로 따로 만들어 주세요.`)}>
            따로 만들기
          </Button>
        )}
      </div>
      <details open={open}>
        <summary className="cursor-pointer text-[15px]">
          <span className="font-serif text-[18px] font-medium">{wiki.title}</span>
          {old && <span className="text-muted"> · 바뀌는 줄 {Math.max(fresh?.size ?? 0, gone.length)}개</span>}
        </summary>
        <div className="mt-2 flex flex-col gap-2">
          {wiki.summary && <p className={smallClass}>{wiki.summary}</p>}
          <Markdown source={wiki.body} fresh={fresh} part />
          <Gone lines={gone} label="바뀌거나 빠지는 예전 줄" />
        </div>
      </details>
      {!!notes && <p className={smallClass}>확정하면 반영한 주석 {notes}개를 지워요</p>}
      {children}
    </section>
  );
}

export function Gone({ lines, label }: { lines: string[]; label: string }) {
  if (!lines.length) return null;
  return (
    <details>
      <summary className="cursor-pointer text-[14px]">
        {label} {lines.length}개
      </summary>
      <ul className="mt-1 flex flex-col gap-0.5 text-[14px] text-muted">
        {lines.map((l, i) => (
          <li key={i}>
            <s>{l}</s>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** 물음에 버튼으로 답하기 */
export function Choices({ list, disabled, onPick }: { list: string[]; disabled: boolean; onPick: (text: string) => void }) {
  return (
    <div role="group" aria-label="고를 답" className="flex flex-wrap gap-2">
      {list.map((c) => (
        <Button key={c} size="sm" disabled={disabled} onClick={() => onPick(c)}>
          {c}
        </Button>
      ))}
    </div>
  );
}
