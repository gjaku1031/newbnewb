"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { setSearch } from "@/lib/trail";
import Link from "next/link";
import clsx from "clsx";
import { ChevronRight, Loader2, ShieldAlert } from "lucide-react";
import { ReviewDoneButton } from "@/components/ReviewDoneButton";
import { Button, EmptyState, Group, listClass, Pill, rowClass, smallClass } from "@/components/ui";
import { useSources, useWikiPages } from "@/components/workspace/hooks";
import { mutate, refresh } from "@/components/workspace/store";
import * as actions from "@/lib/api";
import { isDue, useCautions } from "@/lib/cautionStore";
import { fmt } from "@/lib/date";
import { TODAY } from "@/lib/today";
import type { Source } from "@/lib/types";
import { SourceName } from "./badges";
import { PendingPanel } from "./PendingPanel";
import { wikiChapters } from "./structure";
import { WikiSearch } from "./WikiNav";

const ISSUE = { conflict: "근거 충돌", stale: "오래된 내용", orphan: "연결 없음" } as const;
const none = (text: string) => <li className={clsx(rowClass, "text-muted")}>{text}</li>;

/** 위키 첫 화면: 장마다 모든 페이지 + 오늘 복습·점검·최근 원본 */
export function WikiHome() {
  const wikiPages = useWikiPages();
  const sources = useSources();
  const dueCautions = useCautions().filter(isDue).length;
  // 목차 칸이 없는 폭에서만 보이는 검색
  const [query, setQuery] = useState(useSearchParams().get("q") ?? "");
  const q = query.trim().toLowerCase();
  const chapters = wikiChapters(wikiPages)
    .map((c) => ({ ...c, pages: q ? c.pages.filter((p) => p.title.toLowerCase().includes(q)) : c.pages }))
    .filter((c) => c.pages.length > 0);
  // 오늘 복습할 목록은 화면을 연 시점 기준으로 고정 (복습했음을 눌러도 바로 사라지지 않게)
  const [dueSlugs] = useState(() =>
    wikiPages
      .filter((p) => p.review.nextReview <= TODAY)
      .sort((a, b) => a.review.nextReview.localeCompare(b.review.nextReview) || a.review.intervalDays - b.review.intervalDays)
      .map((p) => p.slug),
  );
  const dueReviews = dueSlugs.flatMap((slug) => wikiPages.filter((p) => p.slug === slug));
  const issuePages = wikiPages.filter((p) => p.issues?.length);
  // 정리하지 않았거나 정리 중·실패한 원본은 항상, 나머지는 최근 것 몇 개
  const newest = [...sources].reverse();
  const attention = newest.filter((s) => s.wiki && s.wiki.status !== "done");
  const recentSources = [...attention, ...newest.filter((s) => !attention.includes(s)).slice(0, Math.max(0, 6 - attention.length))];

  return (
    <div
      className="flex flex-col gap-7"
      // 찾던 말을 주소에 남겨 두면, 문서를 보고 돌아왔을 때 그대로 있다
      onClickCapture={(e) => (e.target as Element).closest("a") && setSearch(new URLSearchParams(q ? { q: query.trim() } : {}))}
    >
      <WikiSearch value={query} onChange={setQuery} className="xl:hidden" />
      <PendingPanel />

      <Link href="/wiki/cautions" className={clsx(rowClass, "rounded-card border border-line bg-surface xl:hidden")}>
        <ShieldAlert aria-hidden className="size-5 shrink-0" strokeWidth={1.6} />
        <span className="flex-1">주의할 점</span>
        {dueCautions > 0 && <Pill tone="accent">오늘 {dueCautions}</Pill>}
        <ChevronRight aria-hidden className="size-5 shrink-0 text-muted" strokeWidth={1.6} />
      </Link>

      {wikiPages.length === 0 && <EmptyState title="아직 위키가 비어 있어요">사내 규정·매뉴얼·양식 같은 원본을 올리면 Claude가 읽고 주제별 위키 페이지로 정리해요.</EmptyState>}
      {q && chapters.length === 0 && <p className="text-muted">찾는 페이지가 없어요</p>}

      <div className="grid items-start gap-x-7 gap-y-6 lg:grid-cols-2">
        {chapters.map((c) => (
          <Group
            key={c.category}
            title={
              <>
                <span className="tabular">{c.no}</span> {c.category}
              </>
            }
            right={<span className={clsx(smallClass, "tabular")}>{c.pages.length}</span>}
          >
            <ul className={listClass}>
              {c.pages.map((p) => (
                <li key={p.slug}>
                  <Link href={`/wiki/${p.slug}`} className={rowClass}>
                    <span className="min-w-0 flex-1">{p.title}</span>
                    {!!p.issues?.length && <Pill tone="warn">점검</Pill>}
                  </Link>
                </li>
              ))}
            </ul>
          </Group>
        ))}
      </div>

      <div className="grid items-start gap-7 lg:grid-cols-3">
        <Group title="오늘 복습할 것">
          <ul className={listClass}>
            {dueReviews.length === 0 && none("오늘은 없어요")}
            {dueReviews.map((p) => (
              <li key={p.slug} className={rowClass}>
                <Link href={`/wiki/${p.slug}`} className="min-w-0 flex-1 underline-offset-3 hover:underline">
                  {p.title}
                  <span className={clsx(smallClass, "block tabular")}>{p.review.intervalDays}일마다</span>
                </Link>
                <ReviewDoneButton slug={p.slug} />
              </li>
            ))}
          </ul>
        </Group>

        <Group title="위키 점검">
          <ul className={listClass}>
            {issuePages.length === 0 && none("문제 없어요")}
            {issuePages.flatMap((p) =>
              (p.issues ?? []).map((issue, i) => (
                <li key={`${p.slug}-${i}`}>
                  <Link href={`/wiki/${p.slug}`} className={rowClass}>
                    <span className="min-w-0 flex-1">
                      {p.title}
                      <span className={clsx(smallClass, "block")}>{ISSUE[issue.kind]}</span>
                    </span>
                  </Link>
                </li>
              )),
            )}
          </ul>
        </Group>

        <Group title="최근 들어온 원본">
          <ul className={listClass}>
            {recentSources.length === 0 && none("원본을 올리면 Claude가 읽고 위키로 정리해요")}
            {recentSources.map((s) => (
              <li key={s.id} className={rowClass}>
                <div className="min-w-0 flex-1">
                  <SourceName source={s} day={fmt(s.addedAt, "M/d")} />
                  <SourceWikiStatus source={s} />
                </div>
              </li>
            ))}
          </ul>
        </Group>
      </div>
    </div>
  );
}

/** 위키 머리말의 페이지·원본 수 */
export function WikiCounts() {
  const pages = useWikiPages();
  const sources = useSources();
  return (
    <span className={clsx(smallClass, "tabular")}>
      페이지 {pages.length} · 원본 {sources.length}
    </span>
  );
}

/** 원본을 위키로 정리한 상태 */
function SourceWikiStatus({ source }: { source: Source }) {
  const w = source.wiki;
  if (!w) return null;
  if (w.status === "waiting")
    return (
      <p className={smallClass}>
        아직 위키로 정리하지 않았어요{w.note && <span className="block text-warn">{w.note}</span>}
      </p>
    );
  if (w.status === "processing")
    return (
      <p role="status" className="flex items-center gap-1.5 text-[14px] text-accent-ink">
        <Loader2 aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" strokeWidth={1.6} />
        Claude가 위키로 정리하는 중
      </p>
    );
  if (w.status === "failed")
    return (
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <span className="text-[14px] text-danger">{w.note ?? "위키로 정리하지 못했어요"}</span>
        <Button
          size="sm"
          onClick={async () => {
            await mutate(null, () => actions.retryOrganizeSource(source.id));
            await refresh();
          }}
        >
          다시 정리
        </Button>
      </div>
    );
  const made = w.created?.length ? `새 페이지 ${w.created.length}` : "";
  const changed = w.updated?.length ? `수정 ${w.updated.length}` : "";
  const summary = [made, changed].filter(Boolean).join(" · ");
  return (
    <p className={smallClass} title={w.note}>
      {summary ? `위키 ${summary}` : (w.note ?? "위키에 남길 내용이 없었어요")}
    </p>
  );
}
