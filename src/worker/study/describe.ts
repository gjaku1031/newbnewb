import { bookLines, renumber, roundOf } from "@/modules/study/logic";
import { DONT_KNOW, type Cite, type Question } from "@/modules/study/types";

/**
 * 지금 보는 문제를 말풍선 챗봇이 읽을 글로 (src/worker/chat.ts). 선택지 번호는 모두 화면에 놓인 순서다.
 * picked: 고른 선택지의 원래 번호. null이면 아직 '정답 확인' 전이라 문제와 선택지만 적는다 — 정답도 해설도 나가지 않는다
 */
export function describeQuestion(q: Question, order: number[], picked: number | null): string {
  const place = (choice: number) => `${order.indexOf(choice) + 1}번`;
  const parts = [`${roundOf(q.id)} 문제`, `# 문제\n${q.stem}`];
  if (q.box) parts.push(`# 보기\n${q.box}`);
  parts.push(`# 선택지\n${order.map((choice, i) => `${i + 1}번: ${q.choices[choice]}`).join("\n")}`);
  if (picked === null) parts.push("# 상태\n아직 정답 확인 전. 정답과 해설은 여기에 없다.");
  else {
    parts.push(`# 정답\n${place(q.answer)}`, `# 사용자의 답\n${picked === DONT_KNOW ? "모르겠다고 하고 해설을 봤다" : place(picked)}`);
    if (q.detail) {
      const { why, choices, tip, cites } = q.detail;
      parts.push(`# 해설\n${why.join("\n")}`, `# 선택지마다\n${order.map((choice, i) => `${i + 1}번: ${choices[choice]}`).join("\n")}`, `# 외우기\n${tip}`);
      for (const [id, cite] of Object.entries(cites)) parts.push(`# 책 발췌 [${id}]: ${cite.book} ${cite.page}쪽, ${cite.title}\n${citeText(cite)}`);
    }
    parts.push(`# 책에 실린 해설\n${bookLines(q.explanation, order).join("\n")}`);
    for (const n of q.notices) parts.push(n.kind === "error" ? `# 책의 오류\n책에는: ${renumber(n.book, order)}\n맞는 내용: ${renumber(n.right, order)}` : `# ${n.title}\n${renumber(n.text, order)}`);
  }
  // 화면의 표시를 걷어 낸다: ==강조==, [[각주]]
  return parts.join("\n\n").replace(/==(.+?)==/g, "$1").replace(/\[\[(\w+)\]\]/g, "[$1]");
}

const citeText = ({ lines = [], head, rows = [] }: Cite) => [...lines, ...[...(head ? [head] : []), ...rows].map((cells) => cells.join(" | "))].join("\n");
