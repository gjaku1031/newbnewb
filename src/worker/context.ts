import type { Role } from "@/lib/role";
import type { Db } from "./db/client";
import type { Env } from "./env";

export interface SessionUser {
  /** 이 세션을 연 Passkey */
  passkeyId: string;
  /** 그 Passkey의 권한 */
  role: Role;
}

/** 요청 하나를 처리하는 동안 쓰는 것들 */
export interface Ctx {
  request: Request;
  env: Env;
  db: Db;
  /** 응답을 보낸 뒤나 화면이 닫힌 뒤에도 끝까지 할 일 */
  waitUntil(work: Promise<unknown>): void;
  /** 지금 로그인한 사용자 (요청마다 한 번만 DB에서 확인) */
  user(): Promise<SessionUser | null>;
}
