import { isScreen, SCREEN_HEADER } from "@/lib/live";
import type { Ctx } from "./context";
import type { Env } from "./env";
import { assertSameOrigin, HttpError } from "./http";
import { describeError } from "./logError";

/** 작업공간은 하나라 연결을 모으는 곳도 하나 */
const room = (env: Env) => env.LIVE?.get(env.LIVE.idFromName("workspace"));
const address = (screen: string | null) => `https://live/${isScreen(screen) ? `?screen=${screen}` : ""}`;

/** 작업공간이 바뀌었다고 다른 화면들에 알린다. 저장은 이미 끝난 뒤라 알리지 못해도 실패로 치지 않는다 (화면은 돌아올 때 다시 받는다) */
export function announce(c: Ctx) {
  const to = room(c.env);
  if (!to) return;
  c.waitUntil(to.fetch(address(c.request.headers.get(SCREEN_HEADER)), { method: "POST" }).catch((error) => console.error("[live] 알리지 못함", describeError(error))));
}

/** 화면이 연결을 연다 (GET /api/live). 다른 사이트가 로그인 쿠키로 열지 못하게 출처를 본다 */
export async function openLive(c: Ctx): Promise<Response> {
  assertSameOrigin(c.request, c.env.APP_ORIGIN);
  if (c.request.headers.get("Upgrade")?.toLowerCase() !== "websocket") throw new HttpError(426, "WebSocket으로 열어야 해요");
  const to = room(c.env);
  if (!to) throw new HttpError(503, "실시간 연결을 쓸 수 없어요");
  const screen = new URL(c.request.url).searchParams.get("screen");
  return (await to.fetch(address(screen), { headers: { Upgrade: "websocket" } })) as unknown as Response;
}
