"use client";

import Link from "next/link";
import { Fragment } from "react";
import { headingId, plainText, type TitleOf } from "@/lib/markdownText";
import { useTitleOf } from "@/components/workspace/hooks";

export { extractHeadings } from "@/lib/markdownText";

/**
 * 위키 본문용 아주 작은 마크다운 렌더러.
 * 지원: ## 제목, - 목록, 1. 목록, > 인용, **굵게**, `코드`, [[위키링크]]
 * 실제 서비스에선 remark 등으로 교체 예정.
 */

function inline(text: string, keyBase: string, titleOf: TitleOf): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\[[^\]]+\]\])/g);
  return parts.map((part, i) => {
    const key = `${keyBase}-${i}`;
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={key}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={key}>{part.slice(1, -1)}</code>;
    if (part.startsWith("[[") && part.endsWith("]]")) {
      const slug = part.slice(2, -2);
      const title = titleOf(slug);
      // 아직 없는 페이지는 링크 없이
      if (!title)
        return (
          <span key={key} className="text-muted" title="아직 없는 페이지">
            {slug}
          </span>
        );
      return (
        <Link key={key} href={`/wiki/${slug}`}>
          {title}
        </Link>
      );
    }
    return <Fragment key={key}>{part}</Fragment>;
  });
}

/** tool: 문단마다 붙일 버튼 (줄 번호, 기호를 뺀 글). picked·active: 표시할 줄 */
export function Markdown({ source, tool, picked, active }: { source: string; tool?: (line: number, text: string) => React.ReactNode; picked?: number | null; active?: number }) {
  const titleOf = useTitleOf();
  const mark = (line: number) => ({ "data-line": line, "data-picked": line === picked || undefined, "data-active": line === active || undefined });
  const toolFor = (line: number, text: string) => tool?.(line, plainText(text, titleOf).trim());
  const lines = source.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let h = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.startsWith("## ")) {
      blocks.push(
        <h2 key={i} id={headingId(h++)} className="scroll-mt-6" {...mark(i)}>
          {inline(line.slice(3), `h${i}`, titleOf)}
          {toolFor(i, line.slice(3))}
        </h2>,
      );
      i++;
      continue;
    }
    if (line.startsWith("> ")) {
      const buf: string[] = [];
      const from = i;
      while (i < lines.length && lines[i].startsWith("> ")) buf.push(lines[i++].slice(2));
      blocks.push(
        <blockquote key={`q${i}`} {...mark(from)}>
          {inline(buf.join(" "), `q${i}`, titleOf)}
          {toolFor(from, buf.join(" "))}
        </blockquote>,
      );
      continue;
    }
    if (/^- /.test(line)) {
      const items: string[] = [];
      const from = i;
      while (i < lines.length && /^- /.test(lines[i])) items.push(lines[i++].slice(2));
      blocks.push(
        <ul key={`u${i}`}>
          {items.map((t, k) => (
            <li key={k} {...mark(from + k)}>
              {inline(t, `u${i}-${k}`, titleOf)}
              {toolFor(from + k, t)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }
    if (/^\d+\. /.test(line)) {
      const items: string[] = [];
      const from = i;
      while (i < lines.length && /^\d+\. /.test(lines[i])) items.push(lines[i++].replace(/^\d+\. /, ""));
      blocks.push(
        <ol key={`o${i}`}>
          {items.map((t, k) => (
            <li key={k} {...mark(from + k)}>
              {inline(t, `o${i}-${k}`, titleOf)}
              {toolFor(from + k, t)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }
    blocks.push(
      <p key={i} {...mark(i)}>
        {inline(line, `p${i}`, titleOf)}
        {toolFor(i, line)}
      </p>,
    );
    i++;
  }
  return <div className="prose-wiki">{blocks}</div>;
}
