import { afterAll, beforeEach, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { exportWikiZip } from "@/server/services/wikiExport";
import { wikiPages } from "@/server/db/schema";
import { listWiki } from "@/server/services/wiki";
import { seedDemo } from "./fixtures/seed";
import { wikiZip } from "@/lib/wikiExport";
import { seoulToday } from "@/lib/today";
import { testDb } from "./db";

const { db, close } = testDb();
afterAll(close);
beforeEach(async () => {
  await seedDemo(db, { force: true });
});

it("위키 내보내기: 분류 폴더/slug.md + 목차, [[링크]]는 상대 경로 링크로", async () => {
  const { pages } = await listWiki(db);
  const { bytes, filename } = await exportWikiZip(db);
  expect(filename).toMatch(/^newb-wiki-\d{4}-\d{2}-\d{2}\.zip$/);
  const files = unzipSync(bytes);
  const md = Object.keys(files).filter((k) => k.endsWith(".md") && k !== "README.md");
  expect(md).toHaveLength(pages.length);

  const linked = pages.find((p) => /\[\[[a-z0-9-]+\]\]/.test(p.body))!;
  const target = linked.body.match(/\[\[([a-z0-9-]+)\]\]/)![1];
  const text = strFromU8(files[`${linked.category}/${linked.slug}.md`]);
  expect(text.startsWith(`# ${linked.title}\n`)).toBe(true);
  expect(text).not.toContain(`[[${target}]]`);
  if (pages.some((p) => p.slug === target)) expect(text).toMatch(new RegExp(`\\]\\(\\.\\./[^)]+/${target}\\.md\\)`));

  const readme = strFromU8(files["README.md"]);
  expect(readme).toContain(`페이지 ${pages.length}개`);
  expect(readme).toContain(`(${linked.category}/${linked.slug}.md)`);
});

it("브라우저에서 만드는 zip(src/lib/wikiExport.ts)은 예전 서버가 만든 것과 파일 이름·순서·내용이 모두 같다", async () => {
  // 순서와 폴더 이름이 갈리기 쉬운 문서를 더한다
  const page = { category: "IT 보안/계정", summary: "요약", createdOn: "2026-12-01", updatedOn: "2026-12-02", nextReview: "2026-12-03", intervalDays: 1 };
  await db.insert(wikiPages).values([
    { ...page, slug: "vpn", title: "VPN 접속", body: "[[no-such]] [[account]]" },
    { ...page, slug: "account", title: "account 만들기", body: "본문" },
    { ...page, slug: "zip-rule", title: "압축 파일", body: "본문" },
    { ...page, slug: "two-step", title: "2단계 인증", body: "본문" },
    { ...page, slug: "etc", title: "기타", category: "erp", body: "본문" },
  ]);
  const old = await exportWikiZip(db);
  const made = wikiZip(await listWiki(db), seoulToday());
  const text = (bytes: Uint8Array) => Object.entries(unzipSync(bytes)).map(([name, b]) => [name, strFromU8(b)]);
  expect(text(made.bytes)).toEqual(text(old.bytes));
  expect(made.filename).toBe(old.filename);
});
