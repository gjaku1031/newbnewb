import type { D1Database, D1PreparedStatement } from "@cloudflare/workers-types";
import { matchQuery } from "./words";

/**
 * 이론 책에서 찾기. 챗봇의 도구가 부른다.
 * 공부 자료를 볼 수 있는 로그인(owner, study)을 확인한 뒤에만 부른다. 책을 통째로 내려받게 되므로 결과를 그대로 돌려주는 주소는 만들지 않는다.
 */

export interface BookPage {
  /** readBookPages에 넘기는 번호 */
  id: number;
  book: string;
  /** 인쇄된 쪽 번호. 없는 쪽은 null */
  page: string | null;
  /** 앞쪽에서 이어지는 제목 */
  place: string;
  /** 제목은 #, 표는 마크다운. 연습문제·목차 쪽은 빈 글 */
  text: string;
}

/** 한 번에 돌려주는 쪽 수의 한도 */
export const BOOK_LIMITS = { found: 8, around: 2, question: 200 } as const;

const PAGE = "p.id, b.title as book, p.printed as page, p.place, p.text from";
const within = (n: number, least: number, most: number) => Math.min(Math.max(Math.trunc(n) || 0, least), most);

/** 물은 말이나 낱말에 맞는 쪽을 잘 맞는 것부터. 맞는 쪽이 없으면 빈 목록 */
export const searchBooks = async (d1: D1Database, question: string, count?: number) => rows(findPages(d1, question, count));
/** 그 쪽과 앞뒤 쪽을 책 순서대로. 없는 번호면 빈 목록 */
export const readBookPages = async (d1: D1Database, id: number, around?: number) => rows(pagesAround(d1, id, around));

const rows = async (statement: D1PreparedStatement | null) => (statement ? (await statement.all<BookPage>()).results : []);

/* 여러 번 찾을 때 d1.batch로 한 번에 부르게 문장만 만든다. 찾을 것이 없으면 null */

export function findPages(d1: D1Database, question: string, count = 5): D1PreparedStatement | null {
  const query = matchQuery(question.slice(0, BOOK_LIMITS.question));
  if (!query) return null;
  // 몇 쪽인지 먼저 고르고 글은 그 쪽만 읽는다. bm25의 숫자는 칸(title, body, joined, place)마다의 무게
  return d1
    .prepare(
      `with found as materialized (select rowid id, bm25(book_search, 8, 1, 1, 2) score from book_search where book_search match ?1 order by score limit ?2)
       select ${PAGE} found f join book_pages p on p.id = f.id join books b on b.id = p.id / 1000 order by f.score, p.id`,
    )
    .bind(query, within(count, 1, BOOK_LIMITS.found));
}

export function pagesAround(d1: D1Database, id: number, around = 1): D1PreparedStatement | null {
  if (!Number.isSafeInteger(id)) return null;
  const book = Math.trunc(id / 1000);
  const n = within(around, 0, BOOK_LIMITS.around);
  return d1
    .prepare(`select ${PAGE} book_pages p join books b on b.id = ?2 where p.id between ?3 and ?4 and exists (select 1 from book_pages where id = ?1) order by p.id`)
    // 책의 첫 쪽에서 앞 책의 마지막 쪽으로 넘어가지 않게. 나누기는 여기서 한다: D1은 숫자를 소수로 넘겨 SQL에서 나누면 소수가 된다
    .bind(id, book, Math.max(id - n, book * 1000), Math.min(id + n, book * 1000 + 999));
}
