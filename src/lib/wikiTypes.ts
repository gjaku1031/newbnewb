/** 위키 글과 주석 */

/** 페이지의 글 */
export interface PageContent {
  title: string;
  summary: string;
  body: string;
}

/** 문서에 단 주석 — "어디를 어떻게 고쳐야 하는지". 직접 고치지 않고 채팅이 읽고 반영한다 */
export interface WikiComment {
  id: string;
  slug: string;
  /** null = 문서 전체에 대한 주석 */
  anchor: { quote: string; line: number } | null;
  text: string;
  at: string;
  status: "open";
}
