import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { D1Database } from "@cloudflare/workers-types";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BOOK_LIMITS, readBookPages, searchBooks } from "@/worker/books/search";
import { matchQuery } from "@/worker/books/words";
import { testDb } from "./d1";

/** 넣는 도구로 만든 SQL을 진짜 D1에 넣고 찾는다. 책 글은 모두 지어낸 것 */
type Block = [kind: string, text: string];
const page = (book: string, index: number, printed: string, blocks: Block[], kind = "이론") => ({ book, index, printed, page: kind, blocks: blocks.map(([k, text]) => ({ kind: k, text })) });
const PAGES = [
  page("bread", 7, "", [], "목차·안내"),
  page("bread", 8, "10", [["장", "1 반죽"], ["제목1", "1. 발효"], ["글", "발효는 반죽을 따뜻한 곳에 두는 일이다.\n• 온도 재기를 먼저 한다."], ["표", "| 이름 | 시간 |\n|---|---|\n| 일차 발효 | 60분 |"]]),
  page("bread", 9, "11", [["글", "앞에서 이어지는 글. 오븐의 '예열'은 굽기 전에 한다(제14조)."], ["제목1", "2. 굽기"], ["글", "굽는 온도와 시간을 적는다."]]),
  page("bread", 10, "12", [], "문제"),
  page("bread", 12, "14", [["글", "전문가가 쓰는 DDT 공식. 온도조절기를 쓴다. 행사 정책을 알린다."]]),
  page("tea", 0, "1", [["제목2", "찻잎 사정"], ["글", "찻잎을 고르고 살핀다. 행사 정보도 적는다."]]),
  page("tea", 1, "2", [["글", "물의 온도 조절은 따로 한다."]]),
];

let db: Awaited<ReturnType<typeof testDb>>;
let d1: D1Database;
const dir = mkdtempSync(join(tmpdir(), "books-"));
const statements = (file: string) => readFileSync(join(dir, "out", file), "utf8").trimEnd().split(/;\n(?=insert|delete|select)/);

function build(pages: ReturnType<typeof page>[]) {
  rmSync(join(dir, "in"), { recursive: true, force: true });
  mkdirSync(join(dir, "in"));
  pages.forEach((p, i) => writeFileSync(join(dir, "in", `${i}.json`), JSON.stringify(p)));
  writeFileSync(join(dir, "books.json"), JSON.stringify([{ id: 1, key: "bread", title: "빵 책" }, { id: 2, key: "tea", title: "차 책" }]));
  execFileSync("node", ["tools/study/build-books.mjs", join(dir, "in"), join(dir, "books.json"), join(dir, "out")], { stdio: "pipe" });
}
const load = async () => {
  for (const file of ["book-1.sql", "book-2.sql"]) await d1.batch(statements(file).map((s) => d1.prepare(s)));
};
const failed = async () => {
  const rows = await Promise.all(statements("books-check.sql").map((s) => d1.prepare(s.replace(/;$/, "")).first<{ name: string; ok: number }>()));
  expect(rows.length).toBeGreaterThan(4);
  return rows.filter((r) => r?.ok !== 1);
};
const ids = async (question: string, count?: number) => (await searchBooks(d1, question, count)).map((p) => p.id);

beforeAll(async () => {
  db = await testDb();
  d1 = db.d1;
  build(PAGES);
  await load();
});
afterAll(async () => {
  rmSync(dir, { recursive: true, force: true });
  await db.close();
});

describe("책 넣기", () => {
  it("확인 쿼리가 모두 맞고, 다시 넣어도 그대로다", async () => {
    expect(await failed()).toEqual([]);
    await load();
    expect(await failed()).toEqual([]);
  });

  it("고친 쪽을 다시 넣으면 예전 글로는 찾아지지 않는다", async () => {
    build(PAGES.map((p) => (p.index === 12 ? page("bread", 12, "14", [["글", "호밀 이야기"]]) : p)));
    await load();
    expect(await failed()).toEqual([]);
    expect(await ids("DDT")).toEqual([]);
    expect(await ids("호밀")).toEqual([1012]);
    build(PAGES);
    await load();
    expect(await ids("DDT")).toEqual([1012]);
  });
});

describe("찾기", () => {
  it("책 이름·인쇄된 쪽 번호·이어지는 제목과 글을 준다", async () => {
    expect((await searchBooks(d1, "예열"))[0]).toEqual({
      id: 1009, book: "빵 책", page: "11", place: "1 반죽 > 1. 발효",
      text: "앞에서 이어지는 글. 오븐의 '예열'은 굽기 전에 한다(제14조).\n## 2. 굽기\n굽는 온도와 시간을 적는다.",
    });
  });

  it("조사와 말끝이 붙어도, 두 글자 말도 찾는다", async () => {
    for (const q of ["발효", "발효는 뭐야?", "발효를 하려면", "발효란 무엇인가요"]) expect((await ids(q))[0], q).toBe(1008);
    // 제목에 있는 쪽이 먼저, 그 제목이 이어지는 다음 쪽이 그다음. "행사 정책"을 붙여 읽은 "사정"(1012)에는 걸리지 않는다
    expect(await ids("찻잎의 사정은?")).toEqual([2000, 2001]);
    expect(await ids("사정")).toEqual([2000, 2001]);
  });

  it("띄어쓰기가 달라도 찾는다", async () => {
    expect((await ids("온도조절")).sort()).toEqual([1012, 2001]);
    expect((await ids("온도 조절")).slice(0, 2).sort()).toEqual([1012, 2001]);
  });

  it("영어는 대소문자를 가리지 않고, 조 번호는 붙은 글자까지 본다", async () => {
    expect(await ids("ddt가 뭐야")).toEqual([1012]);
    expect(await ids("제14조")).toEqual([1009]);
    expect(await ids("제1조")).toEqual([]);
  });

  it("찾을 말이 없거나 이상한 글이면 빈 목록", async () => {
    for (const q of ["", "  ?! ", "이건 뭐야?", '"*()^:', "없는낱말뿐"]) expect(await ids(q), q).toEqual([]);
    expect(await ids('발효" OR body : "온도') ).toContain(1008);
    expect(await ids("발효 ".repeat(500))).toContain(1008);
  });

  it("한 번에 주는 쪽 수에 한도가 있다", async () => {
    expect(await ids("온도", 1)).toHaveLength(1);
    expect((await ids("온도", 999)).length).toBeLessThanOrEqual(BOOK_LIMITS.found);
    expect(await ids("온도", Number.NaN)).toHaveLength(1);
  });

  it("말끝을 떼되, 낱말의 끝 글자일 수도 있으면 둘 다 찾는다", () => {
    expect(matchQuery("전문가의")).toContain('"전문 문가"');
    expect(matchQuery("전문가의")).toContain('"전문"');
    expect(matchQuery("정의")).toContain('"정의"');
  });
});

describe("앞뒤 쪽 읽기", () => {
  const read = async (id: number, around?: number) => (await readBookPages(d1, id, around)).map((p) => p.id);

  it("책 순서대로 앞뒤 쪽까지. 글이 없는 쪽도 번호는 준다", async () => {
    const pages = await readBookPages(d1, 1009);
    expect(pages.map((p) => [p.id, p.book, p.page])).toEqual([[1008, "빵 책", "10"], [1009, "빵 책", "11"], [1010, "빵 책", "12"]]);
    expect(pages[2].text).toBe("");
    expect((await readBookPages(d1, 1007, 0))[0].page).toBeNull();
    expect(await read(1009, 0)).toEqual([1009]);
  });

  it("한도보다 넓게 읽거나 다른 책으로 넘어가지 않는다", async () => {
    expect(await read(1010, 500)).toEqual([1008, 1009, 1010, 1012]);
    expect(await read(2000)).toEqual([2000, 2001]);
  });

  it("없는 쪽이면 빈 목록", async () => {
    for (const id of [1011, 0, -5, 9999, 1.5, Number.NaN]) expect(await read(id), `${id}`).toEqual([]);
  });
});
