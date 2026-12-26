"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { headingId, plainText, type TitleOf } from "@/lib/markdownText";
import { markOf } from "@/lib/listText";
import { RECORDS } from "@/lib/wikiDraft";
import { useTitleOf } from "@/components/workspace/hooks";

export { extractHeadings } from "@/lib/markdownText";

/**
 * 위키 본문용 아주 작은 마크다운 렌더러.
 * 지원: ## 제목, - 목록과 1. 목록(들여 쓴 단계까지), > 인용, | 표 |, **굵게**, `코드`, [[위키링크]]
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

/** 목록 한 줄: 들여 쓴 칸, 앞 글자, 글. 한 단계는 빈칸 3개 */
const ITEM = /^( *)([-*]|\d+\.) (.*)$/;
/** 표 한 줄을 칸으로. 칸 안의 |는 \\|로 적는다 */
const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replaceAll("\\|", "|"));
/** 제목 줄 바로 아래의 |---|---:| 줄 */
const isRule = (line: string | undefined) => !!line && /^\|(\s*:?-+:?\s*\|)+\s*$/.test(line);

/** 회차별 기록에서 바로 보이는 수. 새것이 위에 있다 */
const RECENT = 3;
/** fold: 할 때마다 쌓이는 표라 최근 것만 보이고 나머지는 눌러서 본다 */
function Table({ head, rows, fold }: { head: React.ReactNode; rows: React.ReactNode[]; fold: boolean }) {
  const [all, setAll] = useState(false);
  const more = fold ? rows.length - RECENT : 0;
  return (
    <div className="table-wrap">
      <table>
        <thead>{head}</thead>
        <tbody>{more > 0 && !all ? rows.slice(0, RECENT) : rows}</tbody>
      </table>
      {more > 0 && (
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="mt-1 min-h-11 text-[15px] text-muted underline underline-offset-4 hover:text-ink">
          {all ? "최근 기록만 보기" : `지난 기록 ${more}개 더 보기`}
        </button>
      )}
    </div>
  );
}

/** tool: 문단마다 붙일 버튼 (줄 번호, 기호를 뺀 글). picked·active: 표시할 줄. part: 다른 화면에 끼운 조각 (제목에 목차용 id를 달지 않는다). fresh: 새로 쓴 줄 */
export function Markdown({ source, tool, picked, active, part, fresh }: { part?: boolean; fresh?: Set<number>; source: string; tool?: (line: number, text: string) => React.ReactNode; picked?: number | null; active?: number }) {
  const titleOf = useTitleOf();
  const mark = (line: number) => ({ "data-line": line, "data-picked": line === picked || undefined, "data-active": line === active || undefined, "data-fresh": fresh?.has(line) || undefined });
  const toolFor = (line: number, text: string) => tool?.(line, plainText(text, titleOf).trim());
  const lines = source.split("\n");
  /** 목록 하나를 딸린 단계까지 읽는다. dots·numbers: 바깥에 점·번호 목록이 몇 겹인지 → [그린 것, 다음 줄] */
  const readList = (start: number, dots = 0, numbers = 0): [React.ReactNode, number] => {
    const [, space, sign] = ITEM.exec(lines[start])!;
    const numbered = sign.endsWith(".");
    const first = numbered ? Number(sign.slice(0, -1)) : 1;
    const items: { at: number; body: React.ReactNode[] }[] = [];
    let at = start;
    for (; at < lines.length; at++) {
      const m = ITEM.exec(lines[at]);
      if (!m) {
        // 들여 쓴 글은 윗줄에 딸린 것
        if (!lines[at].trim() || !/^\s/.test(lines[at])) break;
        items.at(-1)!.body.push(
          <div key={at} {...mark(at)}>
            {inline(lines[at].trim(), `l${at}`, titleOf)}
            {toolFor(at, lines[at].trim())}
          </div>,
        );
        continue;
      }
      if (m[1].length > space.length) {
        const [inner, next] = readList(at, dots + (numbered ? 0 : 1), numbers + (numbered ? 1 : 0));
        items.at(-1)!.body.push(inner);
        at = next - 1;
        continue;
      }
      if (m[1].length < space.length || m[2].endsWith(".") !== numbered) break;
      const sort = markOf(numbered ? numbers : dots, first + items.length, numbered);
      items.push({
        at,
        body: [
          <div key={at} data-mark={sort} {...mark(at)}>
            {inline(m[3], `l${at}`, titleOf)}
            {toolFor(at, m[3])}
          </div>,
        ],
      });
    }
    const List = numbered ? "ol" : "ul";
    return [
      <List key={`l${start}`} start={numbered && first !== 1 ? first : undefined}>
        {items.map(({ at: key, body }) => (
          <li key={key}>{body}</li>
        ))}
      </List>,
      at,
    ];
  };
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let h = 0;
  /** 지금 어느 제목 아래인지 */
  let under = "";
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.startsWith("## ")) {
      under = line.trimEnd();
      blocks.push(
        <h2 key={i} id={part ? undefined : headingId(h++)} className="scroll-mt-6" {...mark(i)}>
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
      // "> ⚠️ 글"은 주의(노랑), "> 🚨 글"은 경고(빨강) 상자
      const icon = ["⚠️", "🚨"].find((e) => buf[0].startsWith(e));
      if (icon) {
        const text = buf.join(" ").slice(icon.length).trim();
        blocks.push(
          <div key={`q${i}`} role="note" className="callout" data-level={icon === "🚨" ? "danger" : undefined} {...mark(from)}>
            <span role="img" aria-label={icon === "🚨" ? "경고" : "주의"}>{icon}</span>
            <p>{inline(text, `q${i}`, titleOf)}</p>
            {toolFor(from, text)}
          </div>,
        );
        continue;
      }
      blocks.push(
        <blockquote key={`q${i}`} {...mark(from)}>
          {inline(buf.join(" "), `q${i}`, titleOf)}
          {toolFor(from, buf.join(" "))}
        </blockquote>,
      );
      continue;
    }
    if (line.startsWith("|") && isRule(lines[i + 1])) {
      const head = cellsOf(line);
      const right = cellsOf(lines[i + 1]).map((c) => c.endsWith(":"));
      const from = i;
      // 주석은 줄마다 단다. 칸 사이에 빈칸을 둬야 인용문(칸을 빈칸으로 이은 글)을 본문에서 찾을 수 있다
      const row = (at: number, cells: string[], Cell: "th" | "td") => (
        <tr key={at} {...mark(at)}>
          {head.map((_, k) => (
            <Cell key={k} scope={Cell === "th" ? "col" : undefined} data-right={right[k] || undefined}>
              {inline(cells[k] ?? "", `t${at}-${k}`, titleOf)}
              {k < head.length - 1 ? " " : toolFor(at, cells.slice(0, head.length).join(" "))}
            </Cell>
          ))}
        </tr>
      );
      const rows: React.ReactNode[] = [];
      for (i += 2; i < lines.length && lines[i].startsWith("|"); i++) rows.push(row(i, cellsOf(lines[i]), "td"));
      const marked = rows.some((_, k) => k >= RECENT && [picked, active].includes(from + 2 + k)) || !!(fresh && under === RECORDS && rows.some((_, k) => k >= RECENT && fresh.has(from + 2 + k)));
      blocks.push(<Table key={`t${from}`} head={row(from, head, "th")} rows={rows} fold={under === RECORDS && !marked} />);
      continue;
    }
    if (ITEM.test(line)) {
      const [list, next] = readList(i);
      blocks.push(list);
      i = next;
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
  return <div className={part ? "prose-wiki prose-part" : "prose-wiki"}>{blocks}</div>;
}
