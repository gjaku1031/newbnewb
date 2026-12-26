import { bookLines, placeAdds, plain, renumber, roundOf } from "@/modules/study/logic";
import { DONT_KNOW, type Cite, type Figure, type NotePage, type Question } from "@/modules/study/types";

/**
 * 지금 보는 문제를 말풍선 챗봇이 읽을 글로 (src/worker/chat.ts). 선택지 번호는 모두 화면에 놓인 순서다.
 * picked: 고른 선택지의 원래 번호. null이면 아직 '정답 확인' 전이라 문제와 선택지만 적는다 — 정답도 해설도 나가지 않는다
 */
export function describeQuestion(q: Question, order: number[], picked: number | null): string {
  const place = (choice: number) => `${order.indexOf(choice) + 1}번`;
  const parts = [`${roundOf(q.id)} 문제`, `# 문제\n${q.stem}`];
  if (q.box) parts.push(`# 보기\n${q.box}`);
  for (const f of q.figures ?? []) parts.push(`# 자료\n${figureText(f)}`);
  parts.push(`# 선택지\n${order.map((choice, i) => `${i + 1}번: ${q.choices[choice]}`).join("\n")}`);
  if (picked === null) parts.push("# 상태\n아직 정답 확인 전. 정답과 해설은 여기에 없다.");
  else {
    parts.push(`# 정답\n${place(q.answer)}`, `# 사용자의 답\n${picked === DONT_KNOW ? "모르겠다고 하고 해설을 봤다" : place(picked)}`);
    if (q.detail) {
      const { why, choices, tip, cites } = q.detail;
      parts.push(`# 해설\n${why.join("\n")}`, ...(choices.some(Boolean) ? [`# 선택지마다\n${order.map((choice, i) => `${i + 1}번: ${choices[choice]}`).join("\n")}`] : []), ...(tip ? [`# 외우기\n${tip}`] : []));
      for (const [id, cite] of Object.entries(cites)) parts.push(`# 책 발췌 [${id}]: ${cite.book} ${cite.page}쪽, ${cite.title}\n${citeText(cite)}`);
    }
    if (q.explanation) parts.push(`# 책에 실린 해설\n${bookLines(q.explanation, order).join("\n")}`);
    for (const n of q.notices) parts.push(n.kind === "error" ? `# 책의 오류\n책에는: ${renumber(n.book, order)}\n맞는 내용: ${renumber(n.right, order)}` : `# ${n.title}\n${renumber(n.text, order)}`);
    if (q.adds.length) {
      const { at, rest } = placeAdds(q.adds, q.choices.map((text, i) => ({ id: `${i}`, text })));
      parts.push(`# 사용자가 전에 더한 설명\n${[...order.flatMap((choice) => (at[choice] ?? []).map((a) => `${place(choice)} 선택지 아래: ${a.text}`)), ...rest.map((a) => `해설 끝: ${a.text}`)].join("\n")}`);
    }
  }
  return unmark(parts.join("\n\n"));
}

/** 화면의 표시를 걷어 낸다: ==강조==, [[각주]] */
const unmark = (text: string) => text.replace(/==(.+?)==/g, "$1").replace(/\[\[(\w+)\]\]/g, "[$1]");

const citeText = ({ lines = [], head, rows = [] }: Cite) => [...lines, ...[...(head ? [head] : []), ...rows].map((cells) => cells.join(" | "))].join("\n");

const figureText = (f: Figure) => (f.kind === "svg" ? `(그림) ${f.alt}` : [...(f.title ? [f.title] : []), ...[f.head, ...f.rows].map((cells) => cells.join(" | "))].join("\n"));

/** 지금 보는 정리 노트를 챗봇이 읽을 글로. 줄 앞의 [l5]는 설명을 넣을 자리를 고를 때 쓰는 번호. line: 사용자가 누른 줄 */
export function describeNote({ title, note, adds }: NotePage, line: string | null): string {
  const { at, rest } = placeAdds(adds, note.lines.filter((l) => l.kind === "text"));
  const mine = (text: string) => `(사용자가 전에 더한 설명) ${text}`;
  const parts = note.lines.flatMap((l) => {
    if (l.kind === "title") return [`\n## ${l.text}`];
    if (l.kind === "cite") return [`책 발췌, ${note.cites[l.cite].book} ${note.cites[l.cite].page}쪽:\n${unmark(citeText(note.cites[l.cite]))}`];
    if (l.kind === "figure") return [figureText(l.figure)];
    if (l.kind === "error") return [`책 오류 주의: ${plain(l.text)}`];
    return [`[${l.id}] ${plain(l.text)}`, ...(at[l.id] ?? []).map((a) => mine(a.text))];
  });
  parts.push(...rest.map((a) => mine(a.text)));
  const pressed = note.lines.find((l) => l.kind === "text" && l.id === line);
  if (pressed?.kind === "text") parts.push(`\n# 사용자가 지금 누른 줄\n[${pressed.id}] ${plain(pressed.text)}`);
  return `${title} 정리 노트\n${parts.join("\n")}`;
}
