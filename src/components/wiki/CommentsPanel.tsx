"use client";

import { useState } from "react";
import clsx from "clsx";
import { Loader2, MessageSquarePlus, Pencil, Trash2 } from "lucide-react";
import { Sheet } from "@/components/Sheet";
import { Button, fieldClass, IconButton, Pill, smallClass } from "@/components/ui";
import { usePhone } from "@/components/usePhone";
import { fmt } from "@/lib/date";
import type { WikiComment } from "@/lib/wikiTypes";
import { addComment, deleteComment, updateComment } from "./store";

export interface Draft {
  anchor: WikiComment["anchor"];
  text: string;
  /** 수정 중인 주석 id (없으면 새 주석) */
  id?: string;
}

const quoteOf = (anchor: WikiComment["anchor"]) => <span className="line-clamp-2 text-[14px] text-accent-ink">{anchor ? anchor.quote : "문서 전체"}</span>;
const box = "flex flex-col gap-1.5 rounded-btn border bg-surface px-3.5 py-3";

/** 주석 목록 + 작성창(폰은 시트) + 한 번에 Claude에게 반영 요청 */
export function CommentsPanel({
  slug,
  comments,
  draft,
  onDraft,
  activeId,
  onFocus,
  requesting,
  onRequest,
  blocked,
}: {
  slug: string;
  comments: WikiComment[];
  draft: Draft | null;
  onDraft: (d: Draft | null) => void;
  activeId: string | null;
  onFocus: (c: WikiComment) => void;
  requesting: boolean;
  onRequest: () => void;
  /** 반영 요청을 할 수 없는 까닭 */
  blocked?: string;
}) {
  const phone = usePhone();
  const [showClosed, setShowClosed] = useState(false);
  const open = comments.filter((c) => c.status === "open");
  const requested = comments.filter((c) => c.status === "requested");
  const closed = comments.filter((c) => c.status === "applied");
  const list = [...open, ...requested, ...(showClosed ? closed : [])];
  const composer = draft && <Composer key={`${draft.id ?? "new"}-${draft.anchor?.line ?? "doc"}-${draft.anchor?.quote ?? ""}`} draft={draft} slug={slug} onDraft={onDraft} />;

  return (
    <section id="comments" aria-label="주석" className="flex scroll-mt-6 flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-[15px] font-medium text-muted">주석 {open.length}</h2>
        <Button size="sm" onClick={() => onDraft({ anchor: null, text: "" })}>
          <MessageSquarePlus /> 문서에 주석
        </Button>
      </div>

      {phone && composer && (
        <Sheet title="주석" onClose={() => onDraft(null)}>
          {composer}
        </Sheet>
      )}
      {!phone && draft && !draft.id && composer}

      {list.map((c) =>
        !phone && draft?.id === c.id ? (
          composer
        ) : (
          <div key={c.id} className={clsx(box, activeId === c.id ? "border-accent" : "border-line")}>
            <button type="button" onClick={() => onFocus(c)} className="flex flex-col gap-1.5 text-left">
              {quoteOf(c.anchor)}
              <span className="whitespace-pre-wrap">{c.text}</span>
            </button>
            {c.note && <p className="text-[14px] text-warn">{c.note}</p>}
            <div className="flex min-h-8 items-center gap-1.5 text-[14px] text-muted">
              <span className="tabular">{fmt(c.at, "M/d HH:mm")}</span>
              {c.status === "requested" && <Pill>반영 요청됨</Pill>}
              {c.status === "applied" && <Pill tone="ok">반영됨</Pill>}
              {c.status === "open" && (
                <span className="-my-1.5 -mr-2 ml-auto flex">
                  <IconButton label="주석 수정" onClick={() => onDraft({ id: c.id, anchor: c.anchor, text: c.text })}>
                    <Pencil />
                  </IconButton>
                  <IconButton label="주석 삭제" onClick={() => deleteComment(c.id)}>
                    <Trash2 />
                  </IconButton>
                </span>
              )}
            </div>
          </div>
        ),
      )}
      {list.length === 0 && !draft && <p className="text-muted">주석 없음</p>}

      <Button variant="primary" onClick={onRequest} disabled={open.length === 0 || requesting || !!blocked}>
        {requesting ? (
          <>
            <Loader2 className="motion-safe:animate-spin" /> Claude 수정 중
          </>
        ) : (
          `Claude에게 반영 요청${open.length ? ` (${open.length})` : ""}`
        )}
      </Button>
      {blocked && open.length > 0 && <p className={smallClass}>{blocked}</p>}
      {closed.length > 0 && (
        <Button size="sm" variant="ghost" onClick={() => setShowClosed((v) => !v)} aria-expanded={showClosed} className="self-start">
          반영됨 {closed.length} {showClosed ? "숨기기" : "보기"}
        </Button>
      )}
    </section>
  );
}

function Composer({ draft, slug, onDraft }: { draft: Draft; slug: string; onDraft: (d: Draft | null) => void }) {
  const [text, setText] = useState(draft.text);
  const save = () => {
    if (!text.trim()) return;
    if (draft.id) updateComment(draft.id, text);
    else addComment(slug, draft.anchor, text);
    onDraft(null);
  };
  return (
    <div className={clsx(box, "border-accent")}>
      {quoteOf(draft.anchor)}
      <textarea
        autoFocus
        data-autofocus
        aria-label="주석 내용"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
          if (e.key === "Escape") onDraft(null);
        }}
        rows={3}
        placeholder="어떻게 고쳐야 하는지"
        className={clsx(fieldClass, "resize-y")}
      />
      <div className="flex justify-end gap-2.5">
        <Button size="sm" variant="ghost" onClick={() => onDraft(null)}>
          취소
        </Button>
        <Button size="sm" variant="primary" onClick={save} disabled={!text.trim()}>
          {draft.id ? "저장" : "추가"}
        </Button>
      </div>
    </div>
  );
}
