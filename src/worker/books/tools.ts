import type { D1Database } from "@cloudflare/workers-types";
import { findPages, pagesAround, type BookPage } from "./search";

/** 공부 챗봇이 책을 찾아 읽는 도구. 채팅 서버(src/chatd/study.ts)만 부르고, 책 글은 Claude에게만 간다 — 화면으로도 기록으로도 나가지 않는다 */
const PAGES_FOUND = 3;

const show = (p: BookPage) => `[id ${p.id}] ${p.book}, ${p.page === null ? "쪽 번호 없음" : `${p.page}쪽`}${p.place && `\n위 제목: ${p.place}`}\n${p.text || "(연습문제나 목차라 글이 없다)"}`;

export async function lookUp(d1: D1Database, name: string, input: Record<string, unknown>): Promise<string> {
  const [ask, none] =
    name === "find_in_books" && typeof input.words === "string" ? [findPages(d1, input.words, PAGES_FOUND), "맞는 쪽이 없다. 다른 말로 다시 찾거나, 책에서 찾지 못했다고 말한다."]
    : name === "read_book_pages" && Number.isInteger(input.id) ? [pagesAround(d1, input.id as number), "없는 id다."]
    : [null, "없는 도구이거나 넣은 값이 틀렸다."];
  const pages = ask ? (await ask.all<BookPage>()).results : [];
  return pages.length ? pages.map(show).join("\n\n---\n\n") : none;
}
