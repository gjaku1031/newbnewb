"use client";

import Link from "next/link";
import clsx from "clsx";
import { ArrowUpRight, CornerDownLeft, MessageCircleQuestionMark } from "lucide-react";
import { EmptyState, Group, KindTag, listClass, PageBody, PageHeader, rowClass, smallClass, VerdictBadge } from "@/components/ui";
import { displayKind } from "@/lib/items";
import { useItems } from "@/lib/itemStore";
import { useQuestions } from "@/components/workspace/hooks";
import { ItemLink } from "@/components/item/ItemPeek";
import { asideRow } from "./OnThisPage";
import { WikiArticle } from "./WikiArticle";
import { orderedPages } from "./structure";
import { findPage, useWiki } from "./store";

const step = "rounded-btn border border-line px-4 py-3 font-medium hover:bg-sunken";

/** 위키 페이지 화면 (본문·이력·주석 + 쓰인 곳·이전/다음·연결된 페이지) */
export function WikiPageView({ slug }: { slug: string }) {
  const wiki = useWiki();
  const items = useItems();
  const questions = useQuestions();
  const page = findPage(wiki, slug);
  if (!page)
    return (
      <>
        <PageHeader title="위키" />
        <PageBody>
          <EmptyState title="없는 페이지예요">
            <Link href="/wiki" className="underline underline-offset-3">
              위키 홈으로
            </Link>
          </EmptyState>
        </PageBody>
      </>
    );

  const order = orderedPages(wiki.pages);
  const idx = order.findIndex((o) => o.page.slug === slug);
  const here = order[idx];
  const prev = idx > 0 ? order[idx - 1] : undefined;
  const next = idx < order.length - 1 ? order[idx + 1] : undefined;

  const outLinks = page.links.flatMap((s) => wiki.pages.filter((p) => p.slug === s));
  const backLinks = wiki.pages.filter((p) => p.slug !== slug && p.links.includes(slug) && !page.links.includes(p.slug));
  const usedInItems = items.filter((it) => it.wikiRefs.includes(slug));
  const citedIn = questions.filter((q) => q.citations.some((c) => c.wikiSlug === slug));

  return (
    <WikiArticle
      base={page}
      number={here?.number}
      after={
        <>
          {(usedInItems.length > 0 || citedIn.length > 0) && (
            <Group title="쓰인 곳">
              <ul className={listClass}>
                {usedInItems.map((it) => (
                  <li key={it.id}>
                    <ItemLink id={it.id} className={rowClass}>
                      <KindTag kind={displayKind(it)} />
                      <span className="min-w-0 flex-1">{it.title}</span>
                    </ItemLink>
                  </li>
                ))}
                {citedIn.map((q) => (
                  <li key={q.id}>
                    <Link href={`/questions/${q.id}`} className={rowClass}>
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-[14px] text-muted">
                        <MessageCircleQuestionMark aria-hidden className="size-4" strokeWidth={1.6} />
                        질문
                      </span>
                      <span className="min-w-0 flex-1">{q.question}</span>
                      <VerdictBadge v={q.verdict} />
                    </Link>
                  </li>
                ))}
              </ul>
            </Group>
          )}

          <nav aria-label="이전과 다음 문서" className="grid grid-cols-2 gap-2.5">
            {prev && (
              <Link href={`/wiki/${prev.page.slug}`} className={step}>
                <span className={clsx(smallClass, "block")}>이전</span>
                {prev.page.title}
              </Link>
            )}
            {next && (
              <Link href={`/wiki/${next.page.slug}`} className={clsx(step, "col-start-2 text-right")}>
                <span className={clsx(smallClass, "block")}>다음</span>
                {next.page.title}
              </Link>
            )}
          </nav>
        </>
      }
      aside={
        (outLinks.length > 0 || backLinks.length > 0) && (
          <Group title="연결된 페이지">
            <ul className="-mx-2.5">
              {[...outLinks.map((p) => [p, ArrowUpRight] as const), ...backLinks.map((p) => [p, CornerDownLeft] as const)].map(([p, Icon]) => (
                <li key={p.slug}>
                  <Link href={`/wiki/${p.slug}`} className={asideRow}>
                    <Icon aria-hidden className="size-4 shrink-0 text-muted" strokeWidth={1.6} />
                    {p.title}
                  </Link>
                </li>
              ))}
            </ul>
          </Group>
        )
      }
    />
  );
}
