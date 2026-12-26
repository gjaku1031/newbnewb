"use client";

import Link from "next/link";
import clsx from "clsx";
import { ArrowUpRight, CornerDownLeft } from "lucide-react";
import { EmptyState, Group, PageBody, PageHeader, smallClass } from "@/components/ui";
import { asideRow } from "./OnThisPage";
import { WikiArticle } from "./WikiArticle";
import { orderedPages, REFERENCE } from "./structure";
import { findPage, useWiki } from "./store";

const step = "rounded-btn border border-line px-4 py-3 font-medium hover:bg-sunken";

/** 위키 페이지 화면 (본문·주석 + 이전/다음·연결된 페이지) */
export function WikiPageView({ slug }: { slug: string }) {
  const wiki = useWiki();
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

  return (
    <WikiArticle
      base={page}
      number={page.category === REFERENCE ? undefined : here?.number}
      after={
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
