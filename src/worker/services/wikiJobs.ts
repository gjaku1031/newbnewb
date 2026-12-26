import { and, eq, sql } from "drizzle-orm";
import { seoulToday } from "@/lib/today";
import type { OrganizeResult } from "@/lib/wikiJobs";
import { statement, type Db } from "../db/client";
import { guard, isGuardFailure } from "../db/guard";
import { sources, wikiLinks, wikiPages, wikiPageSources } from "../db/schema";
import { enqueue } from "../jobs/queue";
import { BadResult, type Statement, type WorkerKind } from "../jobs/types";
import { linkTargets, rewritePage } from "./wiki";

/**
 * 올린 문서를 Claude가 위키로 정리하는 일. 결과가 오면 바로 바뀐다. 그 사이 문서가 달라졌으면 덮어쓰지 않는다.
 */
const ORGANIZE = "newb.source";

const isPage = (p: unknown): p is { title: string; summary: string; body: string } => {
  const c = p as Record<string, unknown> | null;
  return !!c && typeof c.title === "string" && c.title.length <= 255 && typeof c.summary === "string" && typeof c.body === "string";
};
const LIMIT = 800_000;

/* ───────── 올린 문서 → 위키 ───────── */

/** 문서를 넣는 batch에 함께 넣는 문장 */
export const askOrganize = (db: Db, id: string) => enqueue(db, { kind: ORGANIZE, ref: id });

/** 정리하지 않았거나 실패한 문서를 맡긴다 */
export async function organizeSource(db: Db, id: string) {
  try {
    await db.batch([
      guard(db, sql`exists(select 1 from ${sources} where id = ${id} and wiki_status in ('waiting', 'failed'))`),
      db.update(sources).set({ wikiStatus: "processing" }).where(eq(sources.id, id)),
      askOrganize(db, id),
    ]);
  } catch (e) {
    if (!isGuardFailure(e)) throw e;
  }
}

const ORGANIZE_LOAD = `select json_object('title', title, 'type', type, 'text', (select group_concat(text, '') from (select text from source_texts where source_id = s.id order by part)),
    'pages', (select json_group_array(json_object('slug', slug, 'title', title, 'category', category, 'summary', summary, 'body', body)) from wiki_pages where length(body) < 100000)) as j
  from sources s where id = ? and wiki_status = 'processing'`;

export const organizeJob: WorkerKind = {
  once: true,
  maxResult: LIMIT,
  load: (db, job) => db.$client.prepare(ORGANIZE_LOAD).bind(job.ref).first<string>("j"),
  apply(db, job, result) {
    const r = result as OrganizeResult | null;
    if (typeof r?.note !== "string" || !Array.isArray(r.created) || !Array.isArray(r.updated) || r.created.length + r.updated.length > 20 || !r.created.every(isPage) || !r.updated.every((u) => isPage(u.before) && isPage(u.after)))
      throw new BadResult("문서 정리 결과의 모양이 달라요");
    const today = seoulToday();
    const list = JSON.stringify(r.created.map((p) => ({ ...p, links: linkTargets(p.slug, p.body) })));
    const writes: Statement[] = [guard(db, sql`exists(select 1 from ${sources} where id = ${job.ref} and wiki_status = 'processing')`)];
    if (r.created.length)
      writes.push(
        statement(db, sql`insert into ${wikiPages} (slug, title, category, summary, body, created_on, updated_on)
          select value ->> 'slug', value ->> 'title', value ->> 'category', value ->> 'summary', value ->> 'body', ${today}, ${today} from json_each(${list}) where true on conflict (slug) do nothing`),
        statement(db, sql`insert into ${wikiLinks} (from_slug, to_slug, sort) select p.value ->> 'slug', l.value, l.key from json_each(${list}) p, json_each(p.value -> 'links') l where true on conflict do nothing`),
      );
    for (const u of r.updated) writes.push(...rewritePage(db, u.slug, u.before, u.after));
    const slugs = [...r.created.map((p) => p.slug), ...r.updated.map((p) => p.slug)];
    writes.push(
      statement(db, sql`insert into ${wikiPageSources} (slug, source_id, sort) select p.slug, ${job.ref}, 0 from json_each(${JSON.stringify(slugs)}) j join ${wikiPages} p on p.slug = j.value where true on conflict do nothing`),
      db.update(sources).set({ wikiStatus: "done", wikiResult: sql`json_patch(coalesce(wiki_result, '{}'), ${JSON.stringify({ created: r.created.map((p) => p.slug), updated: r.updated.map((p) => p.slug), note: r.note })})` }).where(eq(sources.id, job.ref)),
    );
    return writes;
  },
  fail: (db, job) => [db.update(sources).set({ wikiStatus: "failed" }).where(and(eq(sources.id, job.ref), eq(sources.wikiStatus, "processing")))],
};
