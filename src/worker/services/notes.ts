import { eq, sql } from "drizzle-orm";
import type { Note } from "@/lib/kakaoTypes";
import { statement, type Db } from "../db/client";
import { notes } from "../db/schema";

/** 노트를 맨 위에 올린다. 이미 있으면 그대로 */
export async function addNote(db: Db, n: Note) {
  await db
    .insert(notes)
    .values({ id: n.id, text: n.text, createdOn: n.at, claude: n.claude ?? false, byRole: n.by, quote: n.quote, sort: sql`(select coalesce(min(sort), 0) - 1 from ${notes})` })
    .onConflictDoNothing();
}

export async function deleteNote(db: Db, id: string) {
  await db.delete(notes).where(eq(notes.id, id));
}

/** 끌어서 정한 순서. 그 사이 새로 올라온 노트는 맨 위에 남는다 */
export async function orderNotes(db: Db, ids: string[]) {
  await statement(
    db,
    sql`update ${notes} set sort = (select key from json_each(${JSON.stringify(ids)}) where value = ${notes.id}) where id in (select value from json_each(${JSON.stringify(ids)}))`,
  );
}
