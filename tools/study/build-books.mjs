/**
 * 옮겨 적은 이론 책(쪽마다 JSON 하나)을 D1에 넣을 SQL로 바꾼다. 자료와 결과는 책 내용이라 저장소 밖에 둔다.
 *
 *   node tools/study/build-books.mjs <쪽 폴더> <books.json> <결과 폴더>
 *   npx wrangler d1 execute newb --local --file <결과 폴더>/book-1.sql   (책마다 하나)
 *   npx wrangler d1 execute newb --local --json --command "$(cat <결과 폴더>/books-check.sql)"   → 모든 줄의 ok가 1이어야 한다
 *   (실제 DB는 --local 대신 --remote)
 *
 * books.json: [{ "id": 1, "key": "쪽 파일의 book 값", "title": "챗봇이 말할 책 이름" }]
 * 파일 하나가 그 책을 지우고 새로 넣는다. 같은 파일을 여러 번 넣어도 결과가 같다.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { joinedPieces, pieces } from "../../src/worker/books/words.ts";

const [input, list, out] = process.argv.slice(2);
if (!input || !list || !out) throw new Error("쓰는 법: node tools/study/build-books.mjs <쪽 폴더> <books.json> <결과 폴더>");
const books = JSON.parse(readFileSync(list, "utf8"));
const raw = readdirSync(input).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(input, f), "utf8")));
const unknown = raw.find((p) => !books.some((b) => b.key === p.book));
if (unknown) throw new Error(`books.json에 없는 책: ${unknown.book}`);

const literal = (v) => (v === null ? "null" : typeof v === "number" ? String(v) : `'${v.replaceAll("'", "''")}'`);
const MARK = { 장: "# ", 제목1: "## ", 제목2: "### ", 제목3: "#### ", 옆글: "[옆글] ", 상자: "[상자] " };
const DEPTH = { 장: 0, 제목1: 1, 제목2: 2, 제목3: 3 };
const lines = (blocks) => blocks.map((b) => b.text).join("\n");

/** 쪽을 책 순서대로 훑으며, 그 쪽이 시작할 때 이어지고 있던 제목을 적는다 */
function rows(book) {
  const open = [];
  return raw
    .filter((p) => p.book === book.key)
    .sort((a, b) => a.index - b.index)
    .map(({ index, printed, page: kind, blocks }) => {
      if (!(Number.isInteger(index) && index >= 0 && index < 1000)) throw new Error(`쪽 순서가 틀림: ${book.key} ${index}`);
      const place = open.filter(Boolean).join(" > ");
      for (const b of blocks) if (b.kind in DEPTH) open.splice(DEPTH[b.kind], 4, ...Array(Math.max(0, DEPTH[b.kind] - open.length)).fill(""), b.text);
      const titles = blocks.filter((b) => b.kind in DEPTH);
      return {
        id: book.id * 1000 + index,
        page: [printed || null, kind, place, blocks.map((b) => (MARK[b.kind] ?? "") + b.text).join("\n")],
        search: blocks.length ? [pieces(lines(titles)), pieces(lines(blocks.filter((b) => !(b.kind in DEPTH)))), joinedPieces(lines(blocks)), pieces(place)] : null,
      };
    });
}

/** 여러 줄을 한 문장에: 찾기 표는 문장마다 색인 조각을 쓰므로 묶을수록 쓰는 행이 준다. D1은 문장 하나가 100KB까지 */
function inserts(head, values) {
  const made = [];
  let size = Infinity;
  for (const value of values) {
    const bytes = Buffer.byteLength(value) + 2;
    if (bytes > 90_000) throw new Error(`너무 긴 쪽: ${value.slice(0, 40)}`);
    if (size + bytes > 95_000) {
      made.push([]);
      size = Buffer.byteLength(head);
    }
    made.at(-1).push(value);
    size += bytes;
  }
  return made.map((list) => `${head}${list.join(",\n")};`);
}
const tuple = (id, values) => `(${[id, ...values].map(literal).join(", ")})`;

mkdirSync(out, { recursive: true });
const check = (name, actual, expected) => `select ${literal(name)} name, ${actual} actual, ${literal(expected)} expected, ${actual} = ${literal(expected)} ok`;
const checks = [check("책", "(select count(*) from books)", books.length), check("모든 쪽", "(select count(*) from book_pages)", raw.length)];
const found = new Map();
for (const book of books) {
  const pages = rows(book);
  if (new Set(pages.map((p) => p.id)).size !== pages.length) throw new Error(`같은 쪽이 두 번: ${book.title}`);
  const range = (column) => `${column} between ${book.id * 1000} and ${book.id * 1000 + 999}`;
  const searchable = pages.filter((p) => p.search);
  const statements = [
    `delete from book_search where ${range("rowid")};`,
    `delete from book_pages where ${range("id")};`,
    `insert into books (id, title) values (${book.id}, ${literal(book.title)}) on conflict (id) do update set title = excluded.title where title is not excluded.title;`,
    ...inserts("insert into book_pages (id, printed, kind, place, text) values ", pages.map((p) => tuple(p.id, p.page))),
    ...inserts("insert into book_search (rowid, title, body, joined, place) values ", searchable.map((p) => tuple(p.id, p.search))),
  ];
  const sql = statements.join("\n") + "\n";
  writeFileSync(join(out, `book-${book.id}.sql`), sql);
  console.log(`book-${book.id}.sql: ${pages.length}쪽(찾는 쪽 ${searchable.length}), 문장 ${statements.length}개, ${(Buffer.byteLength(sql) / 1e6).toFixed(1)}MB`);

  checks.push(check(`책 ${book.id} 쪽과 글자 수`, `(select count(*) || ' ' || sum(length(text)) || ' ' || sum(length(place)) || ' ' || count(printed) from book_pages where ${range("id")})`, `${pages.length} ${pages.reduce((n, p) => n + [...p.page[3]].length, 0)} ${pages.reduce((n, p) => n + [...p.page[2]].length, 0)} ${pages.filter((p) => p.page[0]).length}`));
  for (const p of searchable) for (const word of new Set(p.search.join(" ").split(" "))) if (/^[가-힣]{2}$/.test(word)) found.set(word, (found.get(word) ?? 0) + 1);
}
// 찾기 표는 글을 돌려주지 않으므로, 흔한 말부터 드문 말까지 몇 쪽에서 찾아지는지 센다
const words = [...found].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
for (const at of [0, 10, 100, 1000, 5000]) if (words[at]) checks.push(check(`찾기 '${words[at][0]}'`, `(select count(*) from book_search where book_search match '"${words[at][0]}"')`, words[at][1]));
// D1은 union all을 몇 개까지만 이어 준다 → 한 줄씩 따로
writeFileSync(join(out, "books-check.sql"), checks.join(";\n") + ";\n");
console.log(`books-check.sql: 확인 ${checks.length}개`);
