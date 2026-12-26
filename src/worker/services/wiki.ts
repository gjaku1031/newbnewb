import { eq, sql } from "drizzle-orm";
import type { PageContent, WikiComment } from "@/lib/wikiTypes";
import { seoulNow, seoulToday } from "@/lib/today";
import { dtIn } from "@/worker/db/convert";
import { statement, type Db } from "../db/client";
import { wikiComments, wikiLinks, wikiPages } from "../db/schema";
import type { Statement } from "../jobs/types";

/** 위키 문서와 주석. 고치면 바로 바뀌고 예전 글은 남기지 않는다 */

/** 본문의 [[slug]] 링크 대상 (대상 페이지가 아직 없어도 남겨 둔다) */
export const linkTargets = (slug: string, body: string) =>
  [...new Set([...body.matchAll(/\[\[([a-z0-9-]{1,128})(?:\|[^\]]*)?\]\]/g)].map((m) => m[1]))].filter((t) => t !== slug);

/** 문서가 이 글 그대로인지 */
export const pageIs = (slug: string, p: PageContent) => sql`exists(select 1 from ${wikiPages} where slug = ${slug} and title = ${p.title} and summary = ${p.summary} and body = ${p.body})`;

/** 문서를 고치는 문장들. Claude가 읽은 뒤(before) 사람이나 다른 일이 바꿨으면 아무것도 하지 않는다 */
export function rewritePage(db: Db, slug: string, before: PageContent, after: PageContent): Statement[] {
  const links = JSON.stringify(linkTargets(slug, after.body));
  return [
    statement(db, sql`update ${wikiPages} set title = ${after.title}, summary = ${after.summary}, body = ${after.body}, updated_on = ${seoulToday()} where slug = ${slug} and ${pageIs(slug, before)}`),
    statement(db, sql`delete from ${wikiLinks} where from_slug = ${slug} and ${pageIs(slug, after)}`),
    statement(db, sql`insert into ${wikiLinks} (from_slug, to_slug, sort) select ${slug}, value, key from json_each(${links}) where ${pageIs(slug, after)}`),
  ];
}

/** 새 문서를 넣는 문장들. slug가 이미 있으면 아무것도 하지 않는다 */
export function insertPage(db: Db, slug: string, category: string, page: PageContent): Statement[] {
  const today = seoulToday();
  return [
    db.insert(wikiPages).values({ slug, category, ...page, createdOn: today, updatedOn: today }).onConflictDoNothing(),
    statement(db, sql`insert into ${wikiLinks} (from_slug, to_slug, sort) select ${slug}, value, key from json_each(${JSON.stringify(linkTargets(slug, page.body))}) where ${pageIs(slug, page)} on conflict do nothing`),
  ];
}

/** 즐겨찾기 별. 글을 고친 것이 아니라 갱신일은 그대로 둔다 */
export async function starPage(db: Db, slug: string, starred: boolean) {
  await db.update(wikiPages).set({ starred }).where(eq(wikiPages.slug, slug));
}

/* ───────── 주석 ───────── */

export async function addComment(db: Db, c: Pick<WikiComment, "id" | "slug" | "anchor" | "text">) {
  await db.insert(wikiComments).values({ id: c.id, slug: c.slug, anchor: c.anchor, text: c.text, at: dtIn(seoulNow())!, status: "open" });
}

export async function updateComment(db: Db, id: string, text: string) {
  await db.update(wikiComments).set({ text }).where(eq(wikiComments.id, id));
}

export async function deleteComment(db: Db, id: string) {
  await db.delete(wikiComments).where(eq(wikiComments.id, id));
}
