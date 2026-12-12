"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Check, ChevronRight, Loader2, MessageSquarePlus, TriangleAlert, X } from "lucide-react";
import { BackLink } from "@/components/BackLink";
import { CautionBox } from "@/components/caution/CautionBox";
import { Button, Group, IconButton, listClass, Note, Pill, rowClass, smallClass } from "@/components/ui";
import { useClaudeEnabled, useSources, useTitleOf } from "@/components/workspace/hooks";
import { cautionsForWiki, useCautions } from "@/lib/cautionStore";
import { dayLabel, fmt } from "@/lib/date";
import { extractHeadings, Markdown } from "@/lib/markdown";
import type { Source, WikiPage } from "@/lib/types";
import type { Revision, RevisionStatus, RevisionSummary, WikiComment } from "@/lib/wikiTypes";
import { SourceName } from "./badges";
import { CommentsPanel, type Draft } from "./CommentsPanel";
import { diffCount, DiffView } from "./DiffView";
import { loadHistory, useHistory } from "./history";
import { IssueBox } from "./IssueBox";
import { OnThisPage } from "./OnThisPage";
import { applyRevision, cancelRevision, commentsOf, effectivePage, openComments, pendingRevisions, requestClaudeEdit, useWiki } from "./store";
import { WikiTocButton } from "./WikiNav";

const STATUS: Record<RevisionStatus, readonly [label: string, tone?: "ok" | "danger"]> = {
  applied: ["반영됨", "ok"],
  pending: ["확인 대기", "danger"],
  reviewing: ["검토 중"],
  cancelled: ["취소"],
};

const author = (r: Revision) => (r.author === "me" ? "나" : "Claude");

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

/** 위키 본문: 직접 고치지 않고 주석을 달아 Claude에게 한 번에 반영 요청 + 변경 이력 */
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
  const claude = useClaudeEnabled();
  const s = useWiki();
  const titleOf = useTitleOf();
  const cautions = cautionsForWiki(useCautions(), base.slug);
  const wide = useWide();
  const page = effectivePage(s, base);
  const history = useHistory(base.slug, s.pages.find((p) => p.slug === base.slug)?.historyAt);
  const revs = history.revisions ?? [];
  const comments = commentsOf(s, base.slug);
  const open = openComments(s, base.slug);
  const inFlight = pendingRevisions(s).filter((r) => r.slug === base.slug);
  const latestApplied = revs.find((r) => r.status === "applied");

  const [draft, setDraft] = useState<Draft | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [justApplied, setJustApplied] = useState<string | null>(null);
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
      if (!c.anchor || c.status === "applied") continue;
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

  const request = async () => {
    setRequesting(true);
    setJustApplied(null);
    const r = await requestClaudeEdit(base.slug);
    setRequesting(false);
    if (r) setJustApplied(r.id);
  };

  const focusComment = (c: WikiComment) => {
    setActiveId(c.id);
    if (!c.anchor) return;
    bodyRef.current
      ?.querySelector(`[data-line="${c.anchor.line}"]`)
      ?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  };

  const applied = justApplied ? revs.find((r) => r.id === justApplied && r.status === "applied") : undefined;

  const panel = (
    <CommentsPanel
      slug={base.slug}
      comments={comments}
      draft={draft}
      onDraft={setDraft}
      activeId={activeId}
      onFocus={focusComment}
      requesting={requesting}
      onRequest={request}
      blocked={claude ? undefined : "Claude API 키가 없어 반영할 수 없어요 (설정 → Claude API)"}
    />
  );

  const link = "underline underline-offset-3";
  const spinner = <Loader2 aria-hidden className="size-5 shrink-0 motion-safe:animate-spin" strokeWidth={1.6} />;

  return (
    <div className="px-5 pt-3 pb-[calc(120px+env(safe-area-inset-bottom))] md:px-8 md:pt-6 md:pb-25 lg:px-12 lg:pt-8">
      <style>{`::highlight(wiki-comment){background-color:color-mix(in srgb,var(--accent) 30%,transparent)}::highlight(wiki-comment-active){background-color:color-mix(in srgb,var(--accent) 58%,transparent)}`}</style>

      <div className="mb-5 flex min-h-11 items-center gap-1.5 text-[15px] text-muted md:pr-[150px]">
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
            <h1 className="text-[28px] md:text-[34px]">
              {number && <span className="text-muted tabular">{number} </span>}
              {page.title}
            </h1>
            <p className="mt-2 text-[1.06em] text-muted">{page.summary}</p>
            <div className="mt-2.5 flex flex-wrap gap-x-3.5 gap-y-0.5 text-[14px] text-muted">
              <span>{dayLabel(page.updatedAt)} 갱신</span>
              {latestApplied && <span className="tabular">v{latestApplied.version}</span>}
              {page.sourceIds.length > 0 && (
                <a href="#sources" className={link}>
                  근거 {page.sourceIds.length}개
                </a>
              )}
              <a href="#comments" className={link}>
                주석 {open.length}개
              </a>
              <span>
                다음 복습 {dayLabel(page.review.nextReview)} ({page.review.intervalDays}일마다)
              </span>
            </div>
          </header>

          {requesting && (
            <Note tone="accent" role="status">
              <p className="flex items-center gap-2.5">{spinner} Claude가 주석 {open.length}개를 읽고 고치는 중이에요</p>
            </Note>
          )}

          {inFlight.map((r) => (
            <ReviewCard
              key={r.id}
              r={r}
              full={revs.find((x) => x.id === r.id)}
              comments={s.comments}
              onApply={() => {
                applyRevision(r.id);
                setJustApplied(r.id);
              }}
              onCancel={() => cancelRevision(r.id)}
            />
          ))}

          {applied && (
            <Note tone="ok" role="status">
              <p className="flex items-center gap-2.5">
                <Check aria-hidden className="size-5 shrink-0 text-ok" strokeWidth={1.6} />
                <span className="min-w-0 flex-1">
                  v{applied.version} 반영됨 · {applied.message}
                </span>
                <IconButton label="닫기" onClick={() => setJustApplied(null)} className="-my-2 -mr-2">
                  <X />
                </IconButton>
              </p>
            </Note>
          )}

          {page.issues?.map((issue, i) => <IssueBox key={i} issue={issue} />)}

          <CautionBox list={cautions} />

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

          <History revs={history.revisions} failed={history.failed} onRetry={() => loadHistory(base.slug)} comments={s.comments} />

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

/** 주석마다 무엇을 어떻게 고쳤는지 */
function EditNotes({ r, comments }: { r: Revision; comments: WikiComment[] }) {
  if (!r.edits?.length) return null;
  return (
    <ul className="flex flex-col gap-2">
      {r.edits.map((e) => {
        const comment = comments.find((x) => x.id === e.commentId);
        const Icon = e.applied ? Check : X;
        return (
          <li key={e.commentId} className="flex gap-2.5">
            <Icon aria-label={e.applied ? "반영함" : "반영 안 함"} className={clsx("mt-1 size-[18px] shrink-0", e.applied ? "text-ok" : "text-muted")} strokeWidth={1.6} />
            <span className="min-w-0">
              {comment && <span className={clsx(smallClass, "block")}>“{comment.text}”</span>}
              <span className={clsx(!e.applied && "text-muted")}>{e.note}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const REF = { source: "원본", self: "이 페이지", page: "위키" } as const;

function ReviewCard({
  r,
  full,
  comments,
  onApply,
  onCancel,
}: {
  r: RevisionSummary;
  /** 전문은 문서를 연 뒤 따로 온다 */
  full?: Revision;
  comments: WikiComment[];
  onApply: () => void;
  onCancel: () => void;
}) {
  const [showDiff, setShowDiff] = useState(false);

  if (r.status === "reviewing")
    return (
      <Note tone="accent" role="status">
        <p className="flex items-center gap-2.5">
          <Loader2 aria-hidden className="size-5 shrink-0 motion-safe:animate-spin" strokeWidth={1.6} />
          <span>
            Claude가 v{r.version} 검토 중 · {r.message}
          </span>
        </p>
      </Note>
    );

  // 모순이 없으면 저절로 반영되므로, 0건인 채 기다리는 것은 검토를 하지 않은 변경이다 (메모에서 온 것)
  const reviewed = r.conflicts.length > 0;
  return (
    <Note
      tone={reviewed ? "danger" : "warn"}
      icon={TriangleAlert}
      title={reviewed ? `모순 ${r.conflicts.length}건이 있어 반영하지 않았어요` : "모순 검토를 안 해서 아직 반영하지 않았어요"}
      aria-label="변경 확인"
    >
      <p className={smallClass}>
        v{r.version} · {r.message}
      </p>
      {r.conflicts.map((c, i) => (
        <div key={i} className="flex flex-col gap-2">
          <p>
            <Pill>{REF[c.ref.kind]}</Pill>{" "}
            {c.ref.kind === "page" && c.ref.slug ? (
              <Link href={`/wiki/${c.ref.slug}`} className="underline underline-offset-3">
                {c.ref.title}
              </Link>
            ) : (
              c.ref.title
            )}{" "}
            — {c.reason}
          </p>
          {[
            ["지금 근거", c.excerpt],
            ["바꾸려는 내용", c.changed],
          ].map(([label, text]) => (
            <div key={label} className="rounded-[10px] bg-surface px-3 py-2.5">
              <span className="block text-[14px] font-medium text-muted">{label}</span>
              {text}
            </div>
          ))}
        </div>
      ))}
      {full && <EditNotes r={full} comments={comments} />}
      {showDiff && full && <DiffView before={full.before} after={full.after} />}
      <div className="flex flex-wrap items-center gap-2.5">
        <Button size="sm" variant="ghost" onClick={() => setShowDiff((v) => !v)} aria-expanded={showDiff} disabled={!full} className="max-md:w-full">
          변경 내용 {showDiff ? "접기" : "보기"}
          {full && <span className="tabular">({diffCount(full.before, full.after)})</span>}
        </Button>
        <span className="flex-1 max-md:hidden" />
        <Button size="sm" onClick={onCancel} className="max-md:flex-1">
          취소
        </Button>
        <Button size="sm" variant="primary" onClick={onApply} className="max-md:flex-1">
          그래도 반영
        </Button>
      </div>
    </Note>
  );
}

function History({
  revs,
  failed,
  onRetry,
  comments,
}: {
  /** 아직 받는 중이면 없음 */
  revs?: Revision[];
  failed?: boolean;
  onRetry: () => void;
  comments: WikiComment[];
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Group title={revs ? `변경 이력 ${revs.length}` : "변경 이력"}>
      {failed && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-danger">변경 이력을 불러오지 못했어요.</p>
          <Button size="sm" onClick={onRetry}>
            다시 불러오기
          </Button>
        </div>
      )}
      {!!revs?.length && (
        <ol className={listClass}>
          {revs.map((r) => {
            const isOpen = open === r.id;
            const [label, tone] = STATUS[r.status];
            return (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : r.id)}
                  aria-expanded={isOpen}
                  className="flex min-h-14 w-full flex-wrap items-center gap-x-2.5 gap-y-1 px-3.5 py-2 text-left text-[15px] -outline-offset-2 hover:bg-sunken"
                >
                  <ChevronRight aria-hidden className={clsx("size-[18px] shrink-0 text-muted transition-transform", isOpen && "rotate-90")} strokeWidth={1.6} />
                  <span className="tabular">v{r.version}</span>
                  <span className={clsx("min-w-[140px] flex-1", r.status === "cancelled" && "text-muted line-through")}>{r.message}</span>
                  <Pill tone={tone}>{label}</Pill>
                  <span className={clsx(smallClass, "tabular max-md:w-full max-md:pl-7")}>
                    {[r.commentIds?.length ? `주석 ${r.commentIds.length}` : "", diffCount(r.before, r.after), author(r), fmt(r.at, "M/d HH:mm")].filter(Boolean).join(" · ")}
                  </span>
                </button>
                {isOpen && (
                  <div className="flex flex-col gap-2.5 px-3.5 pt-1 pb-4">
                    <EditNotes r={r} comments={comments} />
                    <DiffView before={r.before} after={r.after} />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Group>
  );
}
