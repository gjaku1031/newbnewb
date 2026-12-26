import { createHash, timingSafeEqual } from "node:crypto";
/** API 공통: JSON 응답, 본문 읽기, 요청 출처 확인, 세션 쿠키 */

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** 개인 데이터라 어디에도 저장되지 않게 */
export const json = (data: unknown, init: { status?: number; headers?: Record<string, string> } = {}) =>
  rawJson(JSON.stringify(data ?? null), init);

/** 이미 JSON 글자인 값 */
export const rawJson = (text: string, init: { status?: number; headers?: Record<string, string> } = {}) =>
  new Response(text, {
    status: init.status ?? 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...init.headers },
  });

/**
 * 바꾸는 요청은 우리 화면에서 온 것만 받는다 (다른 사이트가 로그인 쿠키를 빌려 쓰지 못하게).
 * 예전에는 서버 액션이 해 주던 확인이다.
 */
export function assertSameOrigin(request: Request, appOrigin: string) {
  if (request.headers.get("Origin") !== new URL(appOrigin).origin) throw new HttpError(403, "허용되지 않은 출처예요");
}

const MAX_BODY = 2_000_000;

export async function readJson(request: Request, max = MAX_BODY): Promise<unknown> {
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) throw new HttpError(415, "JSON만 받아요");
  if (Number(request.headers.get("Content-Length") ?? 0) > max) throw new HttpError(413, "요청이 너무 커요");
  const text = await request.text();
  if (text.length > max) throw new HttpError(413, "요청이 너무 커요");
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "요청 형식이 올바르지 않아요");
  }
}

/** https면 __Host- 접두사(+Secure)로 하위 도메인·평문 HTTP에서 못 건드리게 */
function sessionCookie(appOrigin: string) {
  const secure = appOrigin.startsWith("https://");
  return { name: secure ? "__Host-newb_session" : "newb_session", secure };
}

export function readSession(request: Request, appOrigin: string): string | undefined {
  const { name } = sessionCookie(appOrigin);
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

/** token이 null이면 쿠키를 지운다 */
export function setSession(appOrigin: string, token: string | null, maxAgeSeconds = 0) {
  const { name, secure } = sessionCookie(appOrigin);
  return `${name}=${token ?? ""}; Path=/; Max-Age=${token ? maxAgeSeconds : 0}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

const MIN_TOKEN = 32;
const digest = (s: string) => createHash("sha256").update(s).digest();

/** 로그인 대신 토큰을 쓰는 곳(실행기, 채팅 서버)의 문. 토큰을 넣지 않은 서버에서는 아무도 쓸 수 없다 */
export function assertToken(request: Request, token: string | undefined) {
  const given = /^Bearer (\S+)$/.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!token || token.length < MIN_TOKEN || !given || !timingSafeEqual(digest(given), digest(token))) throw new HttpError(401, "토큰이 맞지 않아요");
}
