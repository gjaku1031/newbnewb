import type { Proposal } from "./kakaoTypes";

/** 카톡 읽기: Worker(kakaoRead.ts)가 실행기(kinds/newb-kakao.ts)에 넘기는 것과 돌려받는 것 */

export interface ReadMessage {
  id: string;
  /** 한국 시간 "YYYY-MM-DDTHH:mm" */
  at: string;
  /** 카톡에 보이는 이름. 직책으로 바꾸는 데만 쓰고 결과에는 넣지 않는다 */
  name: string;
  mine: boolean;
  text: string;
}
export interface ReadRoom {
  id: string;
  name: string;
  /** 이번에 읽은 마지막 글의 순서값 */
  readTo: string;
  messages: ReadMessage[];
}
export interface KakaoInput {
  today: string;
  rooms: ReadRoom[];
  /** 아래는 실행기가 가져갈 때 Worker가 붙인다 */
  events: { id: string; title: string; start: string; end: string | null }[];
  tasks: string[];
  notes: string[];
  pages: { slug: string; title: string; summary: string }[];
}
export interface FoundAlert {
  /** 글 번호 + 종류 + 순서. 같은 글로 두 번 만들지 않게 */
  source: string;
  proposal: Proposal;
  quote: string;
  by: string;
  room: string;
  saidAt: string;
}

const HIDDEN = "(가림)";
/** 비밀번호·인증번호로 보이는 값 */
const SECRET = /((?:비밀\s*번호|비번|패스워드|암호|인증\s*번호|인증\s*코드|주민\s*(?:등록\s*)?번호|계좌\s*(?:번호)?|password|passwd|pass|pwd|pw|p\/w|pin)\s*(?:는|은|이|가)?\s*[:=\-–]?\s*)(\S*[A-Za-z0-9!@#$%^&*]{3,}\S*)/gi;
const LABEL_ONLY = /^(?:.*\s)?(?:비밀\s*번호|비번|패스워드|암호|인증\s*번호|password|pwd|pw)\s*(?:는|은)?\s*[:=]?\s*$/i;
const RESIDENT = /\b\d{6}\s*-\s*[1-8]\d{6}\b/g;
const CARD = /\b\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{4}\b/g;

/** Claude에게 넘기기 전에 비밀번호, 인증번호, 주민번호, 카드번호로 보이는 것을 가린다 */
export function hideSecrets(text: string): string {
  const lines = text.replace(RESIDENT, HIDDEN).replace(CARD, HIDDEN).replace(SECRET, (_, label: string) => label + HIDDEN).split("\n");
  // "비번:" 다음 줄에 값만 적은 것
  return lines.map((l, i) => (i && LABEL_ONLY.test(lines[i - 1]) && l.trim() && !/[가-힣]/.test(l) ? HIDDEN : l)).join("\n");
}
