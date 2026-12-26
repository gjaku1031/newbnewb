import type { WikiPage } from "./types";

/** 글이 불완전한 까닭. 본문의 "확인할 것"에 `- **충돌**: …`처럼 적는다 */
export const CHECK_KINDS = ["충돌", "빈칸", "질문"] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];
export interface WikiCheck {
  kind: CheckKind;
  text: string;
}

export const CHECKS = "## 확인할 것";

/** 본문의 "## 확인할 것" 목록. 종류를 안 적은 줄은 질문으로 본다 */
export function checksOf(page: Pick<WikiPage, "body">): WikiCheck[] {
  const out: WikiCheck[] = [];
  let inside = false;
  for (const line of page.body.split("\n")) {
    if (line.startsWith("## ")) inside = line.trimEnd() === CHECKS;
    else if (inside && line.startsWith("- ")) {
      const m = /^- \*\*(충돌|빈칸|질문)\*\*:\s*(.+)$/.exec(line);
      out.push(m ? { kind: m[1] as CheckKind, text: m[2] } : { kind: "질문", text: line.slice(2).trim() });
    }
  }
  return out;
}
