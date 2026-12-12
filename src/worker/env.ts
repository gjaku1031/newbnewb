import type { D1Database, Fetcher } from "@cloudflare/workers-types";

/** wrangler.jsonc의 바인딩·변수·비밀값 */
export interface Env {
  DB: D1Database;
  /** 정적 화면 (next build가 만든 out/) */
  ASSETS: Fetcher;
  /** 사용자가 여는 주소 — Passkey와 쿠키, 요청 출처 확인이 이 값에 묶인다 */
  APP_ORIGIN: string;
  /** Claude 작업 실행기의 토큰 (비밀값, 32자 이상). 없으면 /api/runner/* 를 아무도 쓸 수 없다 */
  RUNNER_TOKEN?: string;
  /** 말풍선 챗봇(chat.ts)이 쓰는 Claude API 키 (비밀값). 다른 Claude 일은 실행기가 한다 */
  ANTHROPIC_API_KEY?: string;
  /** 시험에서 가짜 응답 서버를 쓸 때만. 실제 서버에는 넣지 않는다 */
  ANTHROPIC_BASE_URL?: string;
  CLAUDE_MODEL?: string;
}
