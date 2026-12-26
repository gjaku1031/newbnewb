import { sql } from "drizzle-orm";
import { seoulToday } from "@/lib/today";
import { CHECKS } from "@/lib/wikiChecks";
import { newId } from "@/worker/ids";
import { statement, type Db } from "../db/client";
import { wikiPages } from "../db/schema";
import type { Statement } from "../jobs/types";

/** 사람이 알려 주거나 수락한 줄, 메모에서 나온 줄을 위키에 바로 쌓는다 */

const HEADING = "## 알려준 내용";
export const NEW_CATEGORY = "새로 알게 된 것";

const bullets = (lines: string[]) => lines.map((l) => `- ${l.replace(/\s+/g, " ").trim()}`).join("\n");

/** 있는 페이지들의 끝에 줄을 덧붙이는 문장. 맨 아래 '확인할 것'은 늘 끝에 남긴다. 없는 페이지는 건너뛴다 */
export const appendLines = (db: Db, pages: { slug: string; lines: string[] }[], heading = HEADING): Statement =>
  statement(db, sql`update ${wikiPages} set updated_on = ${seoulToday()},
    body = c.head || iif(instr(c.head, ${heading}) > 0, char(10), char(10, 10) || ${heading} || char(10)) || c.text || iif(c.tail = '', '', char(10) || c.tail)
    from (select slug, text, iif(at > 0, rtrim(substr(body, 1, at), char(10)), body) as head, iif(at > 0, substr(body, at), '') as tail
      from (select p.slug, p.body, j.value ->> 'text' as text, instr(p.body, char(10) || ${CHECKS}) as at
        from json_each(${JSON.stringify(pages.map((p) => ({ slug: p.slug, text: bullets(p.lines) })))}) j join wiki_pages p on p.slug = j.value ->> 'slug')) c
    where ${wikiPages.slug} = c.slug`);

/** 줄 몇 개로 새 페이지를 만드는 문장 */
export function createPage(db: Db, slug: string, title: string, lines: string[]): Statement {
  const today = seoulToday();
  return db.insert(wikiPages).values({ slug, title: title.slice(0, 255), category: NEW_CATEGORY, summary: "", body: bullets(lines), createdOn: today, updatedOn: today });
}

/** slug가 있으면 그 페이지에, 없거나 그사이 지워졌으면 새 페이지로 */
export async function keepInWiki(db: Db, where: { slug?: string; title: string }, lines: string[]): Promise<{ slug: string; write: Statement }> {
  if (where.slug) {
    const found = await db.$client.prepare("select 1 from wiki_pages where slug = ?").bind(where.slug).first();
    if (found) return { slug: where.slug, write: appendLines(db, [{ slug: where.slug, lines }]) };
  }
  const slug = newId("note-").toLowerCase();
  return { slug, write: createPage(db, slug, where.title, lines) };
}
