import type { D1Database, DurableObjectNamespace, Fetcher } from "@cloudflare/workers-types";

/** wrangler.jsonc의 바인딩·변수·비밀값 */
export interface Env {
  DB: D1Database;
  /** 열려 있는 화면들과의 연결 (live.ts). 없으면 다른 기기의 변경은 화면으로 돌아올 때 보인다 */
  LIVE?: DurableObjectNamespace;
  /** 정적 화면 (next build가 만든 out/) */
  ASSETS: Fetcher;
  /** 사용자가 여는 주소 — Passkey와 쿠키, 요청 출처 확인이 이 값에 묶인다 */
  APP_ORIGIN: string;
  /** 카톡이 도는 PC의 Beeper로 가는 길 (Workers VPC). 공개 주소가 없다 */
  BEEPER?: Fetcher;
  /** Beeper의 토큰 (비밀값) */
  BEEPER_TOKEN?: string;
  /** 시험에서 가짜 Beeper를 쓸 때만. 실제 서버에는 넣지 않는다 */
  BEEPER_URL?: string;
  /** 이 서버(VM)의 채팅 서버(src/chatd)로 가는 길 (Workers VPC) */
  CHATD?: Fetcher;
  /** 채팅 서버의 토큰 (비밀값). Worker가 채팅 서버를 부를 때와, 채팅 서버가 책을 물을 때 쓴다 */
  CHAT_TOKEN?: string;
  /** 시험에서 가짜 채팅 서버를 쓸 때만. 실제 서버에는 넣지 않는다 */
  CHATD_URL?: string;
  /** Claude 작업 실행기의 토큰 (비밀값, 32자 이상). 없으면 /api/runner/* 를 아무도 쓸 수 없다 */
  RUNNER_TOKEN?: string;
}
