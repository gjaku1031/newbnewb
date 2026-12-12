import { strToU8, zipSync, type Zippable } from "fflate";
import type { WikiPage } from "./types";

/**
 * 위키 내보내기: 분류 폴더 / slug.md (머리에 제목·요약·근거 원본) + 목차 README.md를 zip 하나로.
 * [[slug]] 링크는 다른 마크다운 편집기에서도 열리게 상대 경로 링크로 바꾼다.
 * 압축은 서버의 CPU 한도(10ms) 안에 안 끝나므로 브라우저에서 만든다.
 */
export function wikiZip(wiki: { pages: WikiPage[]; sources: { id: string; title: string }[] }, today: string): { bytes: Uint8Array<ArrayBuffer>; filename: string } {
  // 예전 DB 정렬과 같게: 대소문자를 가리지 않고, 영문이 한글보다 먼저
  const { compare } = new Intl.Collator("en", { sensitivity: "base" });
  const pages = [...wiki.pages].sort((a, b) => compare(a.category, b.category) || compare(a.title, b.title));

  const folder = (category: string) => category.replace(/[\\/:*?"<>|]+/g, "_").trim() || "일반";
  const pathOf = new Map(pages.map((p) => [p.slug, `${folder(p.category)}/${p.slug}.md`]));
  const titleOf = new Map(pages.map((p) => [p.slug, p.title]));
  const sourceTitle = new Map(wiki.sources.map((s) => [s.id, s.title]));

  const files: Zippable = {};
  for (const p of pages) {
    const body = p.body.replace(/\[\[([^\]|]+)\]\]/g, (_, slug: string) =>
      pathOf.has(slug) ? `[${titleOf.get(slug)}](../${pathOf.get(slug)})` : slug,
    );
    const src = p.sourceIds.flatMap((id) => sourceTitle.get(id) ?? []);
    const head = [`# ${p.title}`, "", `> ${p.summary}`, "", `- 분류: ${p.category}`, `- 마지막 수정: ${p.updatedAt}`];
    if (src.length) head.push(`- 근거 원본: ${src.join(", ")}`);
    files[pathOf.get(p.slug)!] = strToU8(`${head.join("\n")}\n\n---\n\n${body}\n`);
  }

  const byCategory = new Map<string, WikiPage[]>();
  for (const p of pages) byCategory.set(p.category, [...(byCategory.get(p.category) ?? []), p]);
  const index = [`# newb 위키 (${today} 내보냄)`, "", `페이지 ${pages.length}개`, ""];
  for (const [category, list] of byCategory) {
    index.push(`## ${category}`, "", ...list.map((p) => `- [${p.title}](${pathOf.get(p.slug)}) — ${p.summary}`), "");
  }
  files["README.md"] = strToU8(index.join("\n"));

  return { bytes: zipSync(files, { level: 6 }) as Uint8Array<ArrayBuffer>, filename: `newb-wiki-${today}.zip` };
}
