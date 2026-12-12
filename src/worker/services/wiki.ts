import { and, eq, inArray, sql } from "drizzle-orm";
import type { WikiReview } from "@/lib/types";
import type { Conflict, EditNote, PageContent, Revision, WikiComment } from "@/lib/wikiTypes";
import { nextReviewIn } from "@/lib/review";
import { seoulNow, seoulToday } from "@/lib/today";
import { dtIn } from "@/server/db/convert";
import { newId } from "@/server/ids";
import { statement, type Db } from "../db/client";
import { guard, isGuardFailure } from "../db/guard";
import { wikiComments, wikiLinks, wikiPages, wikiRevisions } from "../db/schema";

/*
 * 위키 변경 관리 — 변경 하나(revision) = before·after 전문을 가진 커밋 하나.
 * 잠금이 없는 D1에서 지키는 것: 버전 번호가 겹치지 않고, 반영은 한 번만, 만든 뒤 문서가 바뀌었으면 덮어쓰지 않는다.
 */

export class WikiError extends Error {}

/* ───────── 변경 요청 ───────── */

export interface RevisionInput {
  slug: string;
  /** 고치기 시작할 때 읽은 내용. 그 사이 문서가 바뀌었으면 반영할 때 이 값과 달라 덮어쓰지 않고 멈춘다 */
  before: PageContent;
  after: PageContent;
  message: string;
  author?: Revision["author"];
  commentIds?: string[];
  edits?: EditNote[];
}

/**
 * 변경 제출 → 검토 중 상태의 새 버전.
 * 버전 번호를 넣는 문장 안에서 매겨 동시에 제출해도 겹치지 않는다 ((slug, version) 유일 색인이 한 번 더 막음).
 */
export async function submitRevision(db: Db, input: RevisionInput): Promise<{ id: string; version: number }> {
  const id = newId(`${input.slug.slice(0, 96)}-r`);
  const commentIds = input.commentIds?.length ? input.commentIds : null;
  const json = (v: unknown) => (v == null ? null : JSON.stringify(v));
  const [, , [made]] = await db.batch([
    statement(
      db,
      sql`insert into ${wikiRevisions} (id, slug, version, at, author, status, message, before, after, conflicts, comment_ids, edits)
        select ${id}, p.slug, (select coalesce(max(version), 0) + 1 from ${wikiRevisions} where slug = p.slug), ${dtIn(seoulNow())},
          ${input.author ?? "me"}, 'reviewing', ${input.message.trim() || "내용 수정"}, ${json(input.before)}, ${json(input.after)}, '[]', ${json(commentIds)}, ${json(input.edits)}
        from ${wikiPages} p where p.slug = ${input.slug}`,
    ),
    // 이 버전을 만든 주석은 '반영 요청됨'으로 (그 사이 다른 버전이 가져간 주석은 두고)
    db
      .update(wikiComments)
      .set({ status: "requested", revisionId: id, note: null })
      .where(and(eq(wikiComments.slug, input.slug), eq(wikiComments.status, "open"), sql`${wikiComments.id} in (select value from json_each(${json(commentIds ?? [])}))`)),
    db.select({ version: wikiRevisions.version }).from(wikiRevisions).where(eq(wikiRevisions.id, id)),
  ]);
  if (!made) throw new WikiError(`없는 위키 페이지: ${input.slug}`);
  return { id, version: made.version };
}

/** 검토하는 사이 다른 변경이 먼저 반영된 경우 — 덮어쓰면 그 변경이 사라진다 */
const STALE: Conflict = {
  ref: { kind: "self", title: "문서가 바뀜" },
  excerpt: "",
  changed: "",
  reason: "이 변경을 만든 뒤 다른 변경이 먼저 반영됐어요. 덮어쓰지 않도록 취소하고 다시 고쳐 주세요.",
};

const isLive = inArray(wikiRevisions.status, ["reviewing", "pending"]);
/** 문서가 이 변경을 만들 때(before) 그대로인지 */
const pageUnchanged = sql`exists(select 1 from ${wikiPages} p where p.slug = ${wikiRevisions.slug}
  and p.title = ${wikiRevisions.before} ->> 'title' and p.summary = ${wikiRevisions.before} ->> 'summary' and p.body = ${wikiRevisions.before} ->> 'body')`;

/** 본문의 [[slug]] 링크 대상 (대상 페이지가 아직 없어도 남겨 둔다) */
export const linkTargets = (slug: string, body: string) =>
  [...new Set([...body.matchAll(/\[\[([a-z0-9-]{1,128})(?:\|[^\]]*)?\]\]/g)].map((m) => m[1]))].filter((t) => t !== slug);

/**
 * 변경 반영. 만든 뒤 문서가 바뀌었으면(다른 변경이 먼저 반영) 덮어쓰지 않고 확인 대기로 돌린다.
 * 이번에 반영했으면 true.
 */
export async function applyRevision(db: Db, id: string): Promise<boolean> {
  const it = eq(wikiRevisions.id, id);
  // after는 만든 뒤 바뀌지 않으므로 미리 읽어 둬도 된다
  const [r] = await db.select({ slug: wikiRevisions.slug, body: sql<string>`${wikiRevisions.after} ->> 'body'` }).from(wikiRevisions).where(and(it, isLive));
  if (!r) return false;
  const after = (key: keyof PageContent) => sql`(select after ->> ${key} from ${wikiRevisions} where id = ${id})`;
  try {
    await db.batch([
      guard(db, sql`exists(select 1 from ${wikiRevisions} where ${and(it, isLive, pageUnchanged)})`),
      db.update(wikiPages).set({ title: after("title"), summary: after("summary"), body: after("body"), updatedOn: seoulToday() }).where(eq(wikiPages.slug, r.slug)),
      db.delete(wikiLinks).where(eq(wikiLinks.fromSlug, r.slug)),
      statement(db, sql`insert into ${wikiLinks} (from_slug, to_slug, sort) select ${r.slug}, value, key from json_each(${JSON.stringify(linkTargets(r.slug, r.body))})`),
      db.update(wikiRevisions).set({ status: "applied" }).where(it),
      // 반영되면 주석은 닫힘
      db.update(wikiComments).set({ status: "applied" }).where(eq(wikiComments.revisionId, id)),
    ]);
    return true;
  } catch (error) {
    if (!isGuardFailure(error)) throw error;
  }
  // 이미 반영·취소됐으면 아무것도 바꾸지 않고, 문서가 달라졌을 때만 확인 대기로
  await db
    .update(wikiRevisions)
    .set({
      status: "pending",
      conflicts: sql`(select json_group_array(json(value)) from (
        select ${JSON.stringify(STALE)} as value union all
        select value from json_each(${wikiRevisions.conflicts}) where value ->> 'reason' <> ${STALE.reason}))`,
    })
    .where(and(it, isLive, sql`not ${pageUnchanged}`));
  return false;
}

export async function cancelRevision(db: Db, id: string) {
  await db.batch([
    db.update(wikiRevisions).set({ status: "cancelled" }).where(and(eq(wikiRevisions.id, id), isLive)),
    // 취소되면 주석은 다시 열림
    db
      .update(wikiComments)
      .set({ status: "open", revisionId: null })
      .where(and(eq(wikiComments.revisionId, id), sql`exists(select 1 from ${wikiRevisions} where id = ${id} and status = 'cancelled')`)),
  ]);
}

/* ───────── 주석 ───────── */

export async function addComment(db: Db, c: Pick<WikiComment, "id" | "slug" | "anchor" | "text">) {
  await db.insert(wikiComments).values({ id: c.id, slug: c.slug, anchor: c.anchor, text: c.text, at: dtIn(seoulNow())!, status: "open" });
}

export async function updateComment(db: Db, id: string, text: string) {
  await db.update(wikiComments).set({ text, note: null }).where(eq(wikiComments.id, id));
}

export async function deleteComment(db: Db, id: string) {
  await db.delete(wikiComments).where(eq(wikiComments.id, id));
}

/* ───────── 복습 ───────── */

const reviewColumns = { nextReview: wikiPages.nextReview, intervalDays: wikiPages.intervalDays, reviewCount: wikiPages.reviewCount };

/** 복습했음 → 다음 복습일을 뒤로 민다. 되돌리기용으로 이전 값을 함께 돌려준다 */
export async function markReviewed(db: Db, slug: string): Promise<{ prev: WikiReview; next: WikiReview }> {
  const [prev] = await db.select(reviewColumns).from(wikiPages).where(eq(wikiPages.slug, slug));
  if (!prev) throw new WikiError(`없는 위키 페이지: ${slug}`);
  const next = { ...nextReviewIn(prev.intervalDays), reviewCount: prev.reviewCount + 1 };
  await setReview(db, slug, next);
  return { prev, next };
}

export async function setReview(db: Db, slug: string, review: WikiReview) {
  await db.update(wikiPages).set(review).where(eq(wikiPages.slug, slug));
}
