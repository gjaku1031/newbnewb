/** workerd에만 있는 것들. workers-types를 통째로 켜면 화면 쪽 DOM 타입과 부딪혀서 쓰는 것만 적는다 */
declare module "cloudflare:workers" {
  export abstract class DurableObject<E = unknown> {
    protected ctx: import("@cloudflare/workers-types").DurableObjectState;
    protected env: E;
    constructor(ctx: import("@cloudflare/workers-types").DurableObjectState, env: E);
  }
}
declare const WebSocketPair: typeof import("@cloudflare/workers-types").WebSocketPair;
declare const WebSocketRequestResponsePair: typeof import("@cloudflare/workers-types").WebSocketRequestResponsePair;
