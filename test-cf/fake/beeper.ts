import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/** 가짜 Beeper. 진짜와 같은 주소와 칸 이름을 쓴다 (글은 최신이 먼저, 한 쪽에 20개) */

export interface FakeMessage {
  id: string;
  senderName?: string;
  timestamp: string;
  text?: string;
  isSender?: boolean;
  isDeleted?: boolean;
}
export const TOKEN = "fake-beeper-token";

export async function fakeBeeper() {
  const chats: { id: string; title: string; type: "single" | "group"; total: number; network?: string; isReadOnly?: boolean }[] = [];
  const messages: Record<string, FakeMessage[]> = {};
  const sent: { room: string; text?: string; file?: { name: string; content: string } }[] = [];
  /** 올려 두었지만 아직 보내지 않은 파일 */
  const uploads = new Map<string, { name: string; content: string }>();
  /** 방마다 보내기를 어떻게 받을지: 상태 번호, 또는 받고도 답하지 않고 끊기. upload는 파일 올리기 (상태 번호) */
  const reply: Record<string, number | "drop"> = {};
  let up = true;
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    if (!up) return void req.socket.destroy();
    const url = new URL(req.url!, "http://x");
    const json = (status: number, body: unknown) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(401, { message: "Unauthorized" });
    if (url.pathname === "/v1/accounts") return json(200, []);
    const page = <T extends { sortKey: string }>(all: T[]) => {
      const cursor = url.searchParams.get("cursor");
      const rest = cursor ? all.filter((x) => Number(x.sortKey) < Number(cursor)) : all;
      const items = rest.slice(0, 20);
      return { items, hasMore: rest.length > 20, oldestCursor: items.at(-1)?.sortKey ?? null, newestCursor: items[0]?.sortKey ?? null };
    };
    if (url.pathname === "/v1/chats") return json(200, page(chats.map((c, i) => ({ id: c.id, network: c.network ?? "KakaoTalk", title: c.title, type: c.type, isReadOnly: !!c.isReadOnly, participants: { items: Array.from({ length: c.total }, (_, n) => ({ isSelf: n === 0 })), hasMore: false, total: c.total }, sortKey: String(1000 - i) }))));
    if (url.pathname === "/v1/assets/upload/base64") {
      if (reply.upload) return json(reply.upload as number, { message: "no" });
      const { fileName, content } = JSON.parse(raw);
      const uploadID = `u${uploads.size + 1}`;
      uploads.set(uploadID, { name: fileName, content });
      return json(200, { uploadID });
    }
    const room = decodeURIComponent(/^\/v1\/chats\/([^/]+)\/messages$/.exec(url.pathname)?.[1] ?? "");
    if (!chats.some((c) => c.id === room)) return json(404, { message: "Not found" });
    if (req.method === "POST") {
      const how = reply[room] ?? 200;
      if (typeof how === "number" && how >= 400) return json(how, { message: "no" });
      const { text, attachment } = JSON.parse(raw);
      sent.push(attachment ? { room, file: uploads.get(attachment.uploadID) } : { room, text: text.replace(/\\([!-/:-@[-`{-~])/g, "$1") });
      return how === "drop" ? void req.socket.destroy() : json(200, { chatID: room, pendingMessageID: "m" });
    }
    // 순서값은 자릿수가 늘 수 있다
    return json(200, page((messages[room] ?? []).map((m, i) => ({ senderID: "@x", type: "TEXT", ...m, sortKey: String(990 + i) })).reverse()));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    env: { BEEPER_URL: url, BEEPER_TOKEN: TOKEN },
    vars: ["--var", `BEEPER_URL:${url}`, "--var", `BEEPER_TOKEN:${TOKEN}`],
    chats,
    messages,
    sent,
    reply,
    power: (on: boolean) => void (up = on),
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
