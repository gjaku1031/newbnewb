"use client";

import { useDocumentTitle, usePathId } from "@/components/usePathId";
import { WikiPageView } from "./WikiPageView";
import { findPage, useWiki } from "./store";

/** /wiki/<slug>. 껍데기를 함께 쓰므로 key로 페이지마다 상태(쓰던 주석 등)를 따로 둔다 */
export function WikiRoute() {
  const slug = usePathId();
  const title = findPage(useWiki(), slug)?.title;
  useDocumentTitle(title ? `${title} · 위키 · newb` : "위키 · newb");
  return <WikiPageView key={slug} slug={slug} />;
}
