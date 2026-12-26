"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { setSearch } from "@/lib/trail";
import Link from "next/link";
import clsx from "clsx";
import { ChevronRight, ListChecks, Loader2 } from "lucide-react";
import { Button, EmptyState, Group, listClass, Pill, rowClass, smallClass, StarButton } from "@/components/ui";
import { useSources, useWikiPages } from "@/components/workspace/hooks";
import { mutate, refresh } from "@/components/workspace/store";
import * as actions from "@/lib/api";
import { fmt } from "@/lib/date";
import type { Source } from "@/lib/types";
import { SourceName } from "./badges";
import { CHECK_KINDS, checksOf } from "@/lib/wikiChecks";
import { toggleFavorite } from "./store";
import { orderedPages, REFERENCE, wikiChapters } from "./structure";
import { checkTone } from "./WikiChecks";
import { WikiSearch } from "./WikiNav";

const none = (text: string) => <li className={clsx(rowClass, "text-muted")}>{text}</li>;

/** 위키 첫 화면: 왼쪽 즐겨찾기, 오른쪽 확인이 필요한 글. 목차 칸이 없는 폭에서는 아래에 전체 글 */
export function WikiHome() {
  const wikiPages = useWikiPages();
  const sources = useSources();
  // 목차 칸이 없는 폭에서만 보이는 검색
  const [query, setQuery] = useState(useSearchParams().get("q") ?? "");
  const q = query.trim().toLowerCase();
  const chapters = wikiChapters(wikiPages)
    .map((c) => ({ ...c, pages: q ? c.pages.filter((p) => p.title.toLowerCase().includes(q)) : c.pages }))
    .filter((c) => c.pages.length > 0);
  const ordered = orderedPages(wikiPages).map((o) => o.page);
  const starred = ordered.filter((p) => p.starred);
  const checks = ordered.map((page) => ({ page, list: checksOf(page) }));
  const total = checks.reduce((n, c) => n + c.list.length, 0);
  // 질문만 있는 글은 모음에서 본다
  const broken = checks.filter((c) => c.list.some((x) => x.kind !== "질문"));
  // 정리 중이거나 실패한 원본은 항상, 나머지는 최근 것 몇 개
  const newest = [...sources].reverse();
  const attention = newest.filter((s) => s.wiki?.status === "processing" || s.wiki?.status === "failed");
  const recentSources = [...attention, ...newest.filter((s) => !attention.includes(s)).slice(0, Math.max(0, 6 - attention.length))];

  return (
    <div
      className="flex flex-col gap-7"
      // 찾던 말을 주소에 남겨 두면, 문서를 보고 돌아왔을 때 그대로 있다
      onClickCapture={(e) => (e.target as Element).closest("a") && setSearch(new URLSearchParams(q ? { q: query.trim() } : {}))}
    >
      <WikiSearch value={query} onChange={setQuery} className="xl:hidden" />

      {wikiPages.length === 0 && <EmptyState title="아직 위키가 비어 있어요">사내 규정·매뉴얼·양식 같은 원본을 올리면 Claude가 읽고 주제별 위키 페이지로 정리해요.</EmptyState>}
      {q && chapters.length === 0 && <p className="text-muted">찾는 페이지가 없어요</p>}

      {!q && wikiPages.length > 0 && (
        <div className="grid items-start gap-x-7 gap-y-7 lg:grid-cols-2">
          <Group title="즐겨찾기">
            <ul className={listClass} data-favorites>
              {starred.length === 0 && none("글 제목 옆의 별을 누르면 여기에 모여요")}
              {starred.map((p) => (
                <li key={p.slug} data-slug={p.slug} className="relative flex items-center">
                  <Link href={`/wiki/${p.slug}`} className={clsx(rowClass, "pr-16")}>
                    <span className="min-w-0">
                      <span className="block">{p.title}</span>
                      <span className={clsx(smallClass, "block")}>{p.summary}</span>
                    </span>
                  </Link>
                  <StarButton on onToggle={() => toggleFavorite(p)} className="!absolute right-4" />
                </li>
              ))}
            </ul>
          </Group>

          <Group title="확인 필요">
            <ul className={listClass}>
              {total === 0 && none("확인할 글이 없어요")}
              {total > 0 && (
                <li>
                  <Link href="/wiki/check" className={clsx(rowClass, "bg-accent-soft font-semibold hover:!bg-accent-soft")}>
                    <ListChecks aria-hidden className="size-5 shrink-0 text-accent-ink" strokeWidth={1.6} />
                    <span className="min-w-0 flex-1">확인할 것 모음</span>
                    <span className="tabular">{total}건</span>
                    <ChevronRight aria-hidden className="size-5 shrink-0" strokeWidth={1.6} />
                  </Link>
                </li>
              )}
              {broken.map(({ page, list }) => (
                <li key={page.slug}>
                  <Link href={`/wiki/${page.slug}`} className={rowClass}>
                    <span className="min-w-0 flex-1">{page.title}</span>
                    <span className="flex shrink-0 gap-1.5">
                      {CHECK_KINDS.map((k) => {
                        const n = list.filter((c) => c.kind === k).length;
                        return (
                          n > 0 && (
                            <Pill key={k} tone={checkTone[k]}>
                              {k} {n}
                            </Pill>
                          )
                        );
                      })}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Group>
        </div>
      )}

      {/* 목차 칸이 있으면 같은 목록이 왼쪽에 늘 보인다 */}
      <div className="grid items-start gap-x-7 gap-y-6 lg:grid-cols-2 xl:hidden">
        {chapters.map((c) => (
          <Group
            key={c.category}
            title={
              <>
                {c.category !== REFERENCE && <span className="tabular">{c.no} </span>}
                {c.category}
              </>
            }
            right={<span className={clsx(smallClass, "tabular")}>{c.pages.length}</span>}
          >
            <ul className={listClass}>
              {c.pages.map((p) => (
                <li key={p.slug}>
                  <Link href={`/wiki/${p.slug}`} className={rowClass}>
                    {p.title}
                  </Link>
                </li>
              ))}
            </ul>
          </Group>
        ))}
      </div>

      {recentSources.length > 0 && (
        <Group title="올린 문서">
        <ul className={listClass}>
          {recentSources.map((s) => (
            <li key={s.id} className={rowClass}>
              <div className="min-w-0 flex-1">
                <SourceName source={s} day={fmt(s.addedAt, "M/d")} />
                <SourceWikiStatus source={s} />
                {s.wiki?.cut && <p className={smallClass}>{s.wiki.cut}</p>}
              </div>
            </li>
          ))}
        </ul>
      </Group>
      )}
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
  if (w.status === "processing")
    return (
      <p role="status" className="flex items-center gap-1.5 text-[14px] text-accent-ink">
        <Loader2 aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" strokeWidth={1.6} />
        Claude가 위키로 정리하는 중
      </p>
    );
  if (w.status === "failed" || w.status === "waiting")
    return (
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {w.status === "failed" ? <span className="text-[14px] text-danger">위키로 정리하지 못했어요</span> : <span className={smallClass}>보관만 하고 있어요</span>}
        <Button
          size="sm"
          onClick={async () => {
            await mutate(null, () => actions.organizeSource(source.id));
            await refresh();
          }}
        >
          {w.status === "failed" ? "다시 정리" : "위키로 정리"}
        </Button>
      </div>
    );
  const made = w.created?.length ? `새 페이지 ${w.created.length}` : "";
  const changed = w.updated?.length ? `수정 ${w.updated.length}` : "";
  const summary = [made, changed].filter(Boolean).join(" · ");
  const first = [...(w.created ?? []), ...(w.updated ?? [])][0];
  return (
    <p className={smallClass}>
      {first ? (
        <Link href={`/wiki/${first}`} className="underline underline-offset-3">
          위키 {summary}
        </Link>
      ) : (
        (w.note ?? "위키에 남길 내용이 없었어요")
      )}
    </p>
  );
}
