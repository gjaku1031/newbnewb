"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronRight, MessageSquarePlus } from "lucide-react";
import { BackLink } from "@/components/BackLink";
import { Group, listClass, rowClass, StarButton } from "@/components/ui";
import { useSources, useTitleOf } from "@/components/workspace/hooks";
import { dayLabel } from "@/lib/date";
import { extractHeadings, Markdown } from "@/lib/markdown";
import type { Source, WikiPage } from "@/lib/types";
import type { WikiComment } from "@/lib/wikiTypes";
import { SourceName } from "./badges";
import { CommentsPanel, type Draft } from "./CommentsPanel";
import { OnThisPage } from "./OnThisPage";
import { commentsOf, effectivePage, toggleFavorite, useWiki } from "./store";
import { WikiTocButton } from "./WikiNav";

/** 오른쪽 칸이 있는 폭인지 (globals.css의 2xl). 주석 목록을 오른쪽 칸에, 아니면 본문 아래에 둔다 */
const WIDE = "(width >= 82.5rem)";
function useWide() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(WIDE);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
}

/** 블록 안에서 인용문 위치를 찾아 Range로 (하이라이트용) */
function findRange(el: Element, quote: string): Range | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let text = "";
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    nodes.push(n as Text);
    text += n.textContent ?? "";
  }
  const start = text.indexOf(quote);
  if (start < 0) return null;
  const end = start + quote.length;
  const range = document.createRange();
  let pos = 0;
  let setStart = false;
  for (const n of nodes) {
    const len = n.textContent?.length ?? 0;
    if (!setStart && start <= pos + len) {
      range.setStart(n, start - pos);
      setStart = true;
    }
    if (setStart && end <= pos + len) {
      range.setEnd(n, end - pos);
      return range;
    }
    pos += len;
  }
  return null;
}

/** 위키 본문: 직접 고치지 않는다. 고칠 곳에 주석을 달아 두고, 업무 가이드의 채팅에서 반영해 달라고 한다 */
export function WikiArticle({
  base,
  number,
  after,
  aside,
}: {
  base: WikiPage;
  number?: string;
  after?: React.ReactNode;
  aside?: React.ReactNode;
}) {
  const s = useWiki();
  const titleOf = useTitleOf();
  const wide = useWide();
  const page = effectivePage(s, base);
  const comments = commentsOf(s, base.slug);

  const [draft, setDraft] = useState<Draft | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [sel, setSel] = useState<{ quote: string; line: number; x: number; y: number } | null>(null);
  /** 눌러서 '주석' 버튼을 띄운 문단 (터치 화면에는 올려놓기가 없다) */
  const [picked, setPicked] = useState<number | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // 본문에서 글자를 선택하면 '주석' 버튼 (마우스·터치 모두)
  useEffect(() => {
    let t: number | undefined;
    const onChange = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        const sl = window.getSelection();
        const root = bodyRef.current;
        if (!sl || sl.isCollapsed || !root || sl.rangeCount === 0) return setSel(null);
        const range = sl.getRangeAt(0);
        if (!root.contains(range.commonAncestorContainer)) return setSel(null);
        const node = range.startContainer;
        const el = (node.nodeType === 1 ? node : node.parentElement) as Element | null;
        const block = el?.closest("[data-line]");
        const quote = sl.toString().split("\n")[0].trim();
        if (!block || !quote) return setSel(null);
        const rect = range.getBoundingClientRect();
        setSel({ quote, line: Number(block.getAttribute("data-line")), x: rect.left + rect.width / 2, y: rect.bottom });
      }, 180);
    };
    const hide = () => setSel(null);
    document.addEventListener("selectionchange", onChange);
    window.addEventListener("scroll", hide, { passive: true });
    return () => {
      document.removeEventListener("selectionchange", onChange);
      window.removeEventListener("scroll", hide);
      window.clearTimeout(t);
    };
  }, []);

  // 주석 단 부분 하이라이트 (CSS Custom Highlight API)
  useEffect(() => {
    const root = bodyRef.current;
    if (!root || typeof CSS === "undefined" || !("highlights" in CSS)) return;
    const normal: Range[] = [];
    const active: Range[] = [];
    for (const c of comments) {
      if (!c.anchor) continue;
      const el = root.querySelector(`[data-line="${c.anchor.line}"]`);
      const r = el && findRange(el, c.anchor.quote);
      if (r) (c.id === activeId ? active : normal).push(r);
    }
    CSS.highlights.set("wiki-comment", new Highlight(...normal));
    CSS.highlights.set("wiki-comment-active", new Highlight(...active));
    return () => {
      CSS.highlights.delete("wiki-comment");
      CSS.highlights.delete("wiki-comment-active");
    };
  }, [comments, activeId, page.body]);

  const startComment = (anchor: WikiComment["anchor"]) => {
    setDraft({ anchor, text: "" });
    setSel(null);
    setPicked(null);
    window.getSelection()?.removeAllRanges();
  };

  const focusComment = (c: WikiComment) => {
    setActiveId(c.id);
    if (!c.anchor) return;
    bodyRef.current
      ?.querySelector(`[data-line="${c.anchor.line}"]`)
      ?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  };

  const panel = (
    <CommentsPanel
      slug={base.slug}
      comments={comments}
      draft={draft}
      onDraft={setDraft}
      activeId={activeId}
      onFocus={focusComment}
    />
  );

  const link = "underline underline-offset-3";

  return (
    <div className="px-5 pt-3 pb-[calc(120px+env(safe-area-inset-bottom))] md:px-8 md:pt-6 md:pb-25 lg:px-12 lg:pt-8">
      <style>{`::highlight(wiki-comment){background-color:color-mix(in srgb,var(--accent) 30%,transparent)}::highlight(wiki-comment-active){background-color:color-mix(in srgb,var(--accent) 58%,transparent)}`}</style>

      <div className="mb-5 flex min-h-11 items-center gap-1.5 text-[15px] text-muted">
        <nav aria-label="위치" className="flex min-w-0 flex-1 items-center gap-1.5">
          {/* 폰에는 들어온 곳으로 가는 버튼, 넓은 화면에는 어느 장의 문서인지 */}
          <BackLink href="/wiki" className="md:hidden" />
          <Link href="/wiki" className="-ml-1.5 inline-flex min-h-11 items-center rounded-[10px] px-1.5 hover:bg-sunken max-md:hidden">
            위키
          </Link>
          <ChevronRight aria-hidden className="size-[18px] max-md:hidden" strokeWidth={1.6} />
          <span className="max-md:hidden">{page.category}</span>
        </nav>
        <WikiTocButton />
      </div>

      <div className="flex flex-col gap-7.5 2xl:grid 2xl:grid-cols-[minmax(0,1fr)_300px] 2xl:items-start 2xl:gap-12">
        <article className="flex min-w-0 flex-col gap-6.5">
          <header>
            <div className="flex items-start justify-between gap-3">
              <h1 className="text-[28px] md:text-[34px]">
                {number && <span className="text-muted tabular">{number} </span>}
                {page.title}
              </h1>
              <StarButton large on={!!page.starred} onToggle={() => toggleFavorite(page)} />
            </div>
            <p className="mt-2 text-[1.06em] text-muted">{page.summary}</p>
            <div className="mt-2.5 flex flex-wrap gap-x-3.5 gap-y-0.5 text-[14px] text-muted">
              <span>{dayLabel(page.updatedAt)} 갱신</span>
              {page.sourceIds.length > 0 && (
                <a href="#sources" className={link}>
                  근거 {page.sourceIds.length}개
                </a>
              )}
              <a href="#comments" className={link}>
                주석 {comments.length}개
              </a>
            </div>
          </header>

          {/* 글자를 선택하거나 문단을 가리키면 '주석' 버튼이 나온다 */}
          <div
            ref={bodyRef}
            onClick={(e) => {
              if ((e.target as Element).closest("a, button") || !window.getSelection()?.isCollapsed) return;
              const line = (e.target as Element).closest<HTMLElement>("[data-line]")?.dataset.line;
              setPicked(line === undefined || Number(line) === picked ? null : Number(line));
            }}
          >
            <Markdown
              source={page.body}
              picked={picked}
              active={comments.find((c) => c.id === activeId)?.anchor?.line}
              tool={(line, quote) => (
                <button type="button" aria-label={`‘${quote.length > 24 ? `${quote.slice(0, 24)}…` : quote}’에 주석`} onClick={() => startComment({ quote, line })} className="comment-here">
                  <MessageSquarePlus aria-hidden className="size-4" strokeWidth={1.6} /> 주석
                </button>
              )}
            />
          </div>

          {!wide && panel}

          <SourceList ids={page.sourceIds} />

          {after}
        </article>

        <aside className="flex flex-col gap-6.5 2xl:sticky 2xl:top-8 2xl:-m-1 2xl:max-h-[calc(100dvh-4rem)] 2xl:overflow-y-auto 2xl:p-1">
          {wide && panel}
          <OnThisPage headings={extractHeadings(page.body, titleOf)} />
          {aside}
        </aside>
      </div>

      {sel && (
        <button
          type="button"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => startComment({ quote: sel.quote, line: sel.line })}
          style={{ left: `clamp(60px, ${sel.x}px, calc(100vw - 60px))`, top: sel.y + 8 }}
          className="fixed z-30 inline-flex min-h-11 -translate-x-1/2 items-center gap-2 rounded-xl bg-btn px-3.5 text-[15px] font-medium text-on-btn"
        >
          <MessageSquarePlus aria-hidden className="size-5" strokeWidth={1.6} /> 주석
        </button>
      )}
    </div>
  );
}

/* 출처 신뢰도 순서: 공식 문서 > 상사 답변 > 동료 조언 > 메모 */
const TRUST_ORDER: Source["type"][] = ["manual", "guideline", "boss_answer", "peer_advice", "note"];

/** 이 페이지의 근거가 된 원본 문서 */
function SourceList({ ids }: { ids: string[] }) {
  const sources = useSources();
  const list = ids
    .map((id) => sources.find((s) => s.id === id))
    .filter((s) => s !== undefined)
    .sort((a, b) => TRUST_ORDER.indexOf(a.type) - TRUST_ORDER.indexOf(b.type));
  if (list.length === 0) return null;
  return (
    <Group id="sources" title={`원본 문서 ${list.length}`} className="scroll-mt-6">
      <ul className={listClass}>
        {list.map((s) => (
          <li key={s.id} className={rowClass}>
            <div className="min-w-0 flex-1">
              <SourceName source={s} day={dayLabel(s.addedAt)} />
            </div>
          </li>
        ))}
      </ul>
    </Group>
  );
}
