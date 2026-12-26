import { and, eq, inArray, sql } from "drizzle-orm";
import type { Result } from "@/lib/api";
import { seoulToday } from "@/lib/today";
import { readGuide, type StoredGuide } from "@/lib/guide";
import { attr, reflected, revOf, safe, slugOf, type KeptWiki, type TalkTask, type WikiDraft } from "@/lib/wikiDraft";
import type { PageContent } from "@/lib/wikiTypes";
import type { Db } from "../db/client";
import { guard, isGuardFailure } from "../db/guard";
import { drafts, wikiComments, wikiPages } from "../db/schema";
import { score } from "./drafts";
import { insertPage, pageIs, rewritePage } from "./wiki";

/** 채팅(src/chatd)에 위키와 주석을 글로 준다. 업무 가이드에는 관련 위키와 이전 업무를 붙이고, 업무 채팅은 스스로 찾아 읽는다. 확정한 초안을 위키에 넣고 되돌린다 */

/** comments: 달린 주석의 JSON */
type Page = PageContent & { slug: string; category: string; comments: string };
const COMMENTS = `(select json_group_array(json_object('id', id, 'quote', anchor ->> 'quote', 'text', text)) from (select id, anchor, text from wiki_comments c where c.slug = wiki_pages.slug order by at)) comments`;

/** 글 하나와 거기 달린 주석. 모양을 바꾸면 src/chatd/guide.ts의 pagesOf도 바꾼다 */
function pageText(p: Page, now = false): string {
  const list = JSON.parse(p.comments) as { id: string; quote: string | null; text: string }[];
  const notes = list.map((c) => `- [${c.id}] ${c.quote ? `“${attr(c.quote)}” 줄` : "글 전체"}\n  ${attr(c.text)}`);
  return `<위키 slug="${p.slug}" rev="${revOf(p)}"${now ? ' now="yes"' : ""} title="${attr(p.title)}" category="${attr(p.category)}" summary="${attr(p.summary)}">\n${safe(p.body)}\n</위키>${notes.length ? `\n위 문서에 달린 주석:\n${notes.join("\n")}` : ""}`;
}

/** 업무 채팅이 읽는 위키 (/api/chatd/wiki). slug가 없으면 목록 */
export async function wikiText(db: Db, slug: string | null): Promise<string> {
  if (slug) {
    const page = await db.$client.prepare(`select slug, title, category, summary, body, ${COMMENTS} from wiki_pages where slug = ?1`).bind(slug).first<Page>();
    return page ? pageText(page) : "그런 slug의 위키 글이 없다. 목록을 다시 본다.";
  }
  const { results } = await db.$client.prepare("select slug, title, category, summary, updated_on day, (select count(*) from wiki_comments c where c.slug = wiki_pages.slug) notes from wiki_pages order by category, title limit 500").all<{ slug: string; title: string; category: string; summary: string; day: string; notes: number }>();
  return results.map((p) => `- slug="${p.slug}" [${attr(p.category)}] ${attr(p.title)}${p.notes ? ` · 주석 ${p.notes}개` : ""} · ${p.day}에 고침 · ${attr(p.summary)}`).join("\n") || "(위키에 아직 글이 없다)";
}

/** 업무 이름의 낱말이 많이 나오는 순. 지금 가이드가 온 문서가 맨 앞 */
const RELATED = `select slug, title, category, summary, body, ${COMMENTS} from wiki_pages order by (slug = ?1 ->> 'page') desc, ${score("title", "summary", "body")} desc, updated_on desc limit 60`;
/** 이름이 비슷한 마친 업무. 지난번에 어떻게 했는지 본다 */
const BEFORE = `select title, coalesce(done_on, created_on) day, substr(coalesce(description, ''), 1, 1500) detail, guide from items
  where kind = 'task' and status = 'done' and id is not ?1 ->> 'id' and ${score("title")} > 0 order by ${score("title")} desc, done_on desc limit 3`;
/** 본문까지 붙이는 수와 글자 */
const FULL = 8;
const BUDGET = 100_000;

export async function describeTask(db: Db, task: TalkTask): Promise<string> {
  const about = JSON.stringify({ id: task.id, title: task.title, page: task.page });
  type Past = { title: string; day: string; detail: string; guide: string | null };
  const [related, past] = await db.$client.batch([db.$client.prepare(RELATED).bind(about), db.$client.prepare(BEFORE).bind(about)]);
  const [results, before] = [related.results as unknown as Page[], past.results as Past[]];
  let left = BUDGET;
  const full = results.slice(0, FULL).filter((p) => (left -= p.body.length) >= 0);
  const rest = results.filter((p) => !full.includes(p));
  return [
    `업무: ${safe(task.title)}`,
    `기간: ${task.start?.slice(0, 10) ?? "모름"} ~ ${task.end?.slice(0, 10) ?? "모름"} (오늘 ${seoulToday()})`,
    `업무 상세:\n${safe(task.detail.trim()) || "(없음)"}`,
    `상태: ${task.done ? "마침" : "진행 중"}`,
    task.guide?.trim() ? `지금 가이드:\n${safe(task.guide.trim())}` : "지금 가이드: (아직 없음)",
    ...before.map((t) => `이전 업무 (참고): ${safe(t.title)} · ${t.day}\n${safe([t.detail, t.guide ? readGuide(JSON.parse(t.guide) as StoredGuide).text.slice(0, 3000) : ""].filter(Boolean).join("\n\n")) || "(적은 것 없음)"}`),
    ...full.map((p) => pageText(p, p.slug === task.page)),
    results.length ? "" : "(위키에 아직 문서가 없다)",
    rest.length ? `그 밖의 문서 (고칠 수 없다): ${rest.map((p) => safe(p.title)).join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

const savedOf = async (db: Db, id: string) => {
  const [draft] = await db.select({ result: drafts.result }).from(drafts).where(and(eq(drafts.id, id), eq(drafts.status, "done")));
  return draft?.result as KeptWiki | undefined;
};
const STALE = "그사이 위키가 바뀌었어요. 한마디 더 보내면 지금 위키에 맞춰 다시 정리해요.";

/** 확정한 초안을 그대로 넣고, 거기에 반영한 주석을 지운다. 같은 초안을 다시 눌러도 한 번만 들어간다 */
export async function keepWiki(db: Db, draft: WikiDraft): Promise<Result<KeptWiki>> {
  const done = await savedOf(db, draft.id);
  if (done) return { ok: true, data: done };
  const after = { title: draft.title, summary: draft.summary.trim(), body: draft.body };
  let before: PageContent | null = null;
  if (draft.slug) {
    [before = null] = await db.select({ title: wikiPages.title, summary: wikiPages.summary, body: wikiPages.body }).from(wikiPages).where(eq(wikiPages.slug, draft.slug));
    if (!before || revOf(before) !== draft.rev) return { ok: false, error: STALE };
  }
  const slug = slugOf(draft);
  // Claude가 읽은 뒤에 고친 주석은 아직 반영하지 않은 것이라 남긴다
  const all = draft.slug && draft.comments?.length ? await db.select({ id: wikiComments.id, anchor: wikiComments.anchor, text: wikiComments.text, at: wikiComments.at }).from(wikiComments).where(eq(wikiComments.slug, slug)) : [];
  const comments = reflected(draft, all);
  const kept: KeptWiki = { id: draft.id, slug, before, after, ...(comments.length && { comments }) };
  try {
    await db.batch([
      guard(db, before ? pageIs(slug, before) : sql`not exists(select 1 from ${wikiPages} where slug = ${slug})`),
      ...(before ? rewritePage(db, slug, before, after) : insertPage(db, slug, draft.category, after)),
      ...(comments.length ? [db.delete(wikiComments).where(inArray(wikiComments.id, comments.map((c) => c.id)))] : []),
      db.insert(drafts).values({ id: draft.id, status: "done", result: kept }),
    ]);
  } catch (e) {
    if (isGuardFailure(e)) return { ok: false, error: STALE };
    throw e;
  }
  return { ok: true, data: kept };
}

/** 확정한 것을 되돌리고 함께 지운 주석을 다시 단다. 그 뒤에 문서가 또 바뀌었으면 그대로 두고 false */
export async function undoKept(db: Db, id: string): Promise<boolean> {
  const kept = await savedOf(db, id);
  if (!kept?.slug || !kept.after) return false;
  try {
    await db.batch([
      guard(db, pageIs(kept.slug, kept.after)),
      ...(kept.before ? rewritePage(db, kept.slug, kept.after, kept.before) : [db.delete(wikiPages).where(eq(wikiPages.slug, kept.slug))]),
      ...(kept.comments?.map((c) => db.insert(wikiComments).values({ ...c, slug: kept.slug, status: "open" }).onConflictDoNothing()) ?? []),
      // 되돌린 초안을 다시 확정할 수 있게
      db.delete(drafts).where(eq(drafts.id, id)),
    ]);
    return true;
  } catch (e) {
    if (isGuardFailure(e)) return false;
    throw e;
  }
}
