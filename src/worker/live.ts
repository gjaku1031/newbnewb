import { DurableObject } from "cloudflare:workers";
import type { DurableObjectState } from "@cloudflare/workers-types";
import { PING, PONG } from "@/lib/live";

/**
 * 열려 있는 화면들과의 연결. 한 화면이 바꾸면 나머지에 "바뀌었다"고만 알리고, 내용은 각자 /api/workspace로 받는다.
 * 연결을 잠재울 수 있는 방식(acceptWebSocket)이라 조용한 동안에는 사용량이 들지 않는다. 저장하는 것은 없다.
 * 로그인 확인은 여기 오기 전에 끝난다 (routes.ts의 live, announce.ts).
 */
export class Live extends DurableObject {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    // 살아 있는지 묻는 글에는 잠을 깨지 않고 답한다
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  async fetch(request: Request): Promise<Response> {
    const screen = new URL(request.url).searchParams.get("screen") ?? "";
    if (request.method === "POST") {
      for (const socket of this.ctx.getWebSockets()) {
        if (screen && this.ctx.getTags(socket).includes(screen)) continue;
        try {
          socket.send("changed");
        } catch {}
      }
      return new Response(null, { status: 204 });
    }
    const { 0: theirs, 1: ours } = new WebSocketPair();
    this.ctx.acceptWebSocket(ours, screen ? [screen] : []);
    return new Response(null, { status: 101, webSocket: theirs } as ResponseInit);
  }

  /** 화면은 PING 말고는 보내지 않는다. 다른 글은 버린다 */
  webSocketMessage() {}
}
