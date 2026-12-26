import { Fragment, type ReactNode } from "react";

/**
 * Claude의 답을 글로만 그린다. 글자를 React 글자로 넣을 뿐이라 HTML은 실행되지 않고 쓴 그대로 보인다.
 * 아는 것: 제목, 목록, 인용, 표, 코드 묶음, **굵게**, `코드`. 링크와 그림은 만들지 않는다.
 */
const inline = (text: string): ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (/^`[^`]+`$/.test(part)) return <code key={i}>{part.slice(1, -1)}</code>;
    return <Fragment key={i}>{part}</Fragment>;
  });

const ITEM = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/;

export function Answer({ text }: { text: string }) {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length; ) {
    const key = i;
    const line = lines[i++];
    if (/^\s*```/.test(line)) {
      const code: string[] = [];
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
      i++;
      blocks.push(
        <pre key={key} tabIndex={0}>
          <code>{code.join("\n")}</code>
        </pre>,
      );
    } else if (/^#{1,6} /.test(line)) {
      blocks.push(<h3 key={key}>{inline(line.replace(/^#+ /, ""))}</h3>);
    } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      blocks.push(<hr key={key} />);
    } else if (ITEM.test(line)) {
      const items = [line];
      while (i < lines.length && ITEM.test(lines[i])) items.push(lines[i++]);
      // 번호는 적힌 그대로 보인다: 사이에 다른 문단이 끼어도 1부터 다시 세지 않는다
      blocks.push(
        <ul key={key}>
          {items.map((item, n) => {
            const [, indent, mark, body] = ITEM.exec(item)!;
            return (
              <li key={n} data-deep={indent.length > 1 || undefined}>
                <span>{/\d/.test(mark) ? mark : "•"}</span>
                <span>{inline(body)}</span>
              </li>
            );
          })}
        </ul>,
      );
    } else if (line.startsWith(">")) {
      const quote = [line];
      while (i < lines.length && lines[i].startsWith(">")) quote.push(lines[i++]);
      blocks.push(<blockquote key={key}>{inline(quote.map((q) => q.replace(/^>\s?/, "")).join("\n"))}</blockquote>);
    } else if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows = [line];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      const cells = rows.filter((r) => !/^[\s|:-]+$/.test(r)).map((r) => r.trim().slice(1, -1).split("|"));
      blocks.push(
        <div key={key} className="overflow-x-auto" tabIndex={0}>
          <table>
            <tbody>
              {cells.map((row, n) => (
                <tr key={n}>{row.map((c, k) => (n ? <td key={k}>{inline(c.trim())}</td> : <th key={k}>{inline(c.trim())}</th>))}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else if (line.trim()) {
      blocks.push(<p key={key}>{inline(line)}</p>);
    }
  }
  return <div className="chat-answer">{blocks}</div>;
}
