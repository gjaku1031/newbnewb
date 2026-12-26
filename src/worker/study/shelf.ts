import type { D1Database } from "@cloudflare/workers-types";
import { z } from "zod";
import type { Book } from "@/modules/study/types";
import { BOOK_MAX, PART_CHARS } from "@/modules/study/shelf";
import { HttpError } from "../http";

/** 책장: 화면에서 올린 HTML 책과 읽던 자리. 글자를 나눠 받아 두고, 다 온 뒤에 책을 만든다. 그 전에 끊기면 책은 보이지 않는다 */

export const NewPart = z.object({ id: z.uuid(), part: z.number().int().min(0).max(Math.ceil(BOOK_MAX / PART_CHARS)), text: z.string().min(1).max(PART_CHARS) }).strict();
export const NewBook = z.object({ id: z.uuid(), title: z.string().trim().min(1).max(200), parts: z.number().int().min(1).max(Math.ceil(BOOK_MAX / PART_CHARS) + 1) }).strict();
export const OldBook = z.object({ id: z.uuid() }).strict();
export const Place = z.object({ id: z.uuid(), block: z.number().int().min(0).max(1_000_000), percent: z.number().int().min(0).max(100) }).strict();

export async function shelf(db: D1Database, who: string): Promise<Book[]> {
  const { results } = await db
    .prepare("select b.id, b.title, b.parts, coalesce(p.block, 0) block, coalesce(p.percent, 0) percent from study_books b left join study_book_places p on p.who = ? and p.book = b.id order by p.at is null, p.at desc, b.added_at desc")
    .bind(who)
    .all<Book>();
  return results;
}

export async function readPart(db: D1Database, id: string, part: number) {
  const row = await db.prepare("select p.text from study_books b join study_book_parts p on p.book = b.id where b.id = ? and p.part = ?").bind(id, part).first<{ text: string }>();
  if (!row) throw new HttpError(404, "없는 책이에요");
  return row;
}

export const savePart = (db: D1Database, p: z.infer<typeof NewPart>) =>
  db.prepare("insert or ignore into study_book_parts (book, part, text) values (?, ?, ?)").bind(p.id, p.part, p.text).run().then(() => {});

/** 같은 이름의 책이 있으면 바꾼다. 읽던 자리는 새 책으로 옮긴다 */
export async function saveBook(db: D1Database, b: z.infer<typeof NewBook>) {
  const came = await db.prepare("select count(*) n from study_book_parts where book = ?").bind(b.id).first<{ n: number }>();
  if (came!.n !== b.parts) throw new HttpError(409, "책이 다 오지 않았어요. 다시 올려 주세요.");
  const old = "select id from study_books where title = ?1 and id <> ?2";
  await db.batch([
    db.prepare(`update or replace study_book_places set book = ?2 where book in (${old})`).bind(b.title, b.id),
    db.prepare(`delete from study_book_parts where book in (${old})`).bind(b.title, b.id),
    db.prepare("delete from study_books where title = ?1 and id <> ?2").bind(b.title, b.id),
    db.prepare("insert or ignore into study_books (id, title, parts) values (?, ?, ?)").bind(b.id, b.title, b.parts),
    // 올리다 만 조각은 하루 뒤에 치운다
    db.prepare("delete from study_book_parts where book not in (select id from study_books) and created_at < strftime('%Y-%m-%d %H:%M:%f', 'now', '-1 day')"),
  ]);
}

export const deleteBook = (db: D1Database, { id }: z.infer<typeof OldBook>) =>
  db.batch(["study_book_places where book", "study_book_parts where book", "study_books where id"].map((t) => db.prepare(`delete from ${t} = ?`).bind(id))).then(() => {});

export const savePlace = (db: D1Database, who: string, p: z.infer<typeof Place>) =>
  db
    .prepare(
      `insert into study_book_places (who, book, block, percent) select ?1, id, ?3, ?4 from study_books where id = ?2
       on conflict (who, book) do update set block = excluded.block, percent = excluded.percent, at = excluded.at`,
    )
    .bind(who, p.id, p.block, p.percent)
    .run()
    .then(() => {});
