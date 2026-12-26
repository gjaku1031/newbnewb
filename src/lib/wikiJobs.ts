import type { PageContent } from "./wikiTypes";

/** 올린 문서를 위키로 정리하기 */

export interface OrganizeInput {
  title: string;
  type: string;
  text: string;
  pages: (PageContent & { slug: string; category: string })[];
}
export interface OrganizeResult {
  note: string;
  created: (PageContent & { slug: string; category: string })[];
  updated: { slug: string; before: PageContent; after: PageContent }[];
}
