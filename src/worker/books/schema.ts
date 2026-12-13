import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/*
 * 챗봇이 찾아보는 이론 책. 사람이 보는 화면은 없다.
 * 책 이름과 글은 저장소에 넣지 않는다 — 저장소 밖에서 만든 SQL로 D1에 넣는다 (tools/study/build-books.mjs).
 * 찾기 표 book_search(FTS5)는 drizzle이 모르는 표라 마이그레이션 0005에 직접 적었다. rowid = book_pages.id
 */

export const books = sqliteTable("books", {
  id: integer("id").primaryKey(),
  title: text("title").notNull(),
});

export const bookPages = sqliteTable("book_pages", {
  /** 책 번호 × 1000 + PDF 안의 순서. 앞뒤 쪽은 앞뒤 번호다 (빈 쪽은 번호가 비어 있다) */
  id: integer("id").primaryKey(),
  /** 인쇄된 쪽 번호. 인쇄되지 않은 쪽은 비어 있다 */
  printed: text("printed"),
  /** 이론 | 문제 | 목차·안내. 이론이 아닌 쪽은 글을 옮겨 적지 않았다 */
  kind: text("kind").notNull(),
  /** 앞쪽에서 이어지는 제목 (큰 제목 > 작은 제목) */
  place: text("place").notNull(),
  text: text("text").notNull(),
});
