import type { Env } from "./env";

/**
 * PC에서 도는 Beeper(카톡)를 부른다. 길: Worker → Workers VPC(BEEPER) → Cloudflare Tunnel → PC의 127.0.0.1:23373
 * 쓰는 것은 방 목록, 글 읽기, 글과 파일 보내기뿐이고, 토큰은 브라우저나 Claude에 주지 않는다.
 */

/** 확실히 닿지 못했거나 거절당함. message는 화면에 그대로 보인다 */
export class BeeperError extends Error {}

const ADDRESS = "http://127.0.0.1:23373";
const OFF = "Beeper에 연결할 수 없어요. PC와 Beeper가 켜져 있는지 확인해 주세요.";

/** 응답을 받으면 그대로, 닿지 못하면 던진다 */
function send(env: Env, path: string, init: { method?: string; body?: string } = {}, seconds = 15): Promise<Response> {
  if (!env.BEEPER_TOKEN || !(env.BEEPER || env.BEEPER_URL)) throw new BeeperError("Beeper를 아직 연결하지 않았어요.");
  const options = {
    ...init,
    headers: { Authorization: `Bearer ${env.BEEPER_TOKEN}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    signal: AbortSignal.timeout(seconds * 1000),
  };
  return env.BEEPER_URL ? fetch(env.BEEPER_URL + path, options) : (env.BEEPER!.fetch(ADDRESS + path, options as never) as unknown as Promise<Response>);
}

async function get<T>(env: Env, path: string): Promise<T> {
  let res: Response;
  try {
    res = await send(env, path);
  } catch (e) {
    throw e instanceof BeeperError ? e : new BeeperError(OFF);
  }
  if (res.ok) return (await res.json()) as T;
  await res.body?.cancel();
  if (res.status === 401 || res.status === 403) throw new BeeperError("Beeper가 연결을 거절했어요. Beeper에서 newb의 연결을 다시 승인해 주세요.");
  throw new BeeperError(res.status >= 500 ? OFF : `Beeper가 요청을 받지 않았어요 (${res.status}).`);
}

interface Page<T> {
  items: T[];
  hasMore: boolean;
  oldestCursor?: string | null;
}
interface BeeperChat {
  id: string;
  network: string;
  title: string;
  type: "single" | "group";
  isReadOnly?: boolean;
  isArchived?: boolean;
  participants: { items: { isSelf: boolean }[]; total: number };
}
export interface BeeperMessage {
  id: string;
  senderID: string;
  senderName?: string;
  timestamp: string;
  sortKey: string;
  type?: string;
  text?: string;
  isSender?: boolean;
  isDeleted?: boolean;
}

const older = (cursor: string) => `?direction=before&cursor=${encodeURIComponent(cursor)}`;
const chatPath = (id: string) => `/v1/chats/${encodeURIComponent(id)}/messages`;

/** 나와의 채팅: 들어 있는 사람이 나 하나뿐인 방 */
const isMine = (c: BeeperChat) => c.type === "single" && c.participants.total === 1 && c.participants.items.length === 1 && c.participants.items[0].isSelf;

/** 글을 쓸 수 있는 카톡 방을 한 쪽씩 */
async function* chats(env: Env) {
  let cursor = "";
  for (let page = 0; page < 10; page++) {
    const { items, hasMore, oldestCursor } = await get<Page<BeeperChat>>(env, `/v1/chats${cursor}`);
    yield items.filter((c) => c.network === "KakaoTalk" && !c.isReadOnly);
    if (!hasMore || !oldestCursor) return;
    cursor = older(oldestCursor);
  }
}

/** 카톡 방 모두 */
export async function listRooms(env: Env) {
  const rooms: { id: string; name: string; detail: string }[] = [];
  for await (const page of chats(env))
    for (const c of page) {
      if (isMine(c)) rooms.push({ id: c.id, name: "나와의 채팅", detail: "나" });
      else rooms.push({ id: c.id, name: c.title.trim().slice(0, 100) || "이름 없는 방", detail: c.type === "single" ? "1:1" : `단체 ${c.participants.total}명` });
    }
  return rooms;
}

/** 나와의 채팅의 방 번호. 카톡에서 한 번이라도 써야 Beeper에 나온다 */
export async function findMyRoom(env: Env): Promise<string> {
  for await (const page of chats(env)) {
    const mine = page.find(isMine);
    if (mine) return mine.id;
  }
  throw new BeeperError("나와의 채팅을 찾지 못했어요. 카톡에서 나와의 채팅에 아무 말이나 한 번 보낸 뒤 다시 눌러 주세요.");
}

/** 보낼 파일을 Beeper에 올려 둔다. 아직 아무에게도 나가지 않는다. content는 base64 */
export async function uploadFile(env: Env, fileName: string, content: string) {
  const mimeType = "application/hwp+zip";
  let res: Response;
  try {
    res = await send(env, "/v1/assets/upload/base64", { method: "POST", body: JSON.stringify({ content, fileName, mimeType }) }, 25);
  } catch (e) {
    throw e instanceof BeeperError ? e : new BeeperError(OFF);
  }
  const made = res.ok ? ((await res.json()) as { uploadID?: string }) : await res.body?.cancel();
  if (!made?.uploadID) throw new BeeperError("Beeper가 파일을 받지 않았어요.");
  return { uploadID: made.uploadID, fileName, mimeType, type: "file" };
}

/** readTo 뒤에 온 글을 오래된 것부터. readTo가 없으면 since(UTC ISO) 뒤의 것 */
export async function newMessages(env: Env, room: string, readTo: string | null, since: string): Promise<BeeperMessage[]> {
  const found: BeeperMessage[] = [];
  let cursor = "";
  for (let page = 0; page < 5; page++) {
    const { items, hasMore } = await get<Page<BeeperMessage>>(env, chatPath(room) + cursor);
    const stop = items.findIndex((m) => (readTo ? !isAfter(m.sortKey, readTo) : m.timestamp < since));
    found.push(...(stop < 0 ? items : items.slice(0, stop)));
    const last = items.at(-1);
    if (stop >= 0 || !hasMore || !last) break;
    cursor = older(last.sortKey);
  }
  return found.reverse();
}

/** 순서값은 숫자로 된 글자일 수 있다 ("999" < "1000") */
const isAfter = (a: string, b: string) => (/^\d+$/.test(a) && /^\d+$/.test(b) && a.length !== b.length ? a.length > b.length : a > b);

/** Beeper가 켜져 있는지. 꺼져 있으면 BeeperError */
export const checkBeeper = (env: Env) => get<unknown>(env, "/v1/accounts").then(() => undefined);

/**
 * Beeper는 글을 마크다운으로 읽어 "1."과 "- "를 목록으로 바꾸고 줄 앞의 빈칸을 지운다. 적은 글자 그대로 나가게 뜻을 없앤다.
 * 줄 앞의 빈칸은 폭이 같은 붙임 빈칸(U+00A0)으로 바꾼다.
 */
export const literal = (text: string) =>
  text
    .replace(/[\\`*_~[\]<>&|#]/g, "\\$&")
    .replace(/^[ \t]+/gm, (space) => "\u00a0".repeat(space.replaceAll("\t", "    ").length))
    .replace(/^(\u00a0*)([-+=])/gm, "$1\\$2")
    .replace(/^(\u00a0*\d+)([.)])/gm, "$1\\$2");

/**
 * 글이나 파일 하나를 보낸다. 보냈으면 "sent", 확실히 안 나갔으면 이유를 던지고(BeeperError),
 * 답을 받지 못해 나갔는지 모르면 "unknown" — 이때 저절로 다시 보내면 두 번 나갈 수 있다.
 */
export async function sendMessage(env: Env, room: string, message: { text: string } | { attachment: Awaited<ReturnType<typeof uploadFile>> }): Promise<"sent" | "unknown"> {
  let res: Response;
  try {
    res = await send(env, chatPath(room), { method: "POST", body: JSON.stringify("text" in message ? { text: literal(message.text) } : message) }, 25);
  } catch (e) {
    if (e instanceof BeeperError) throw e;
    return "unknown";
  }
  await res.body?.cancel();
  if (res.ok) return "sent";
  if (res.status >= 500) return "unknown";
  throw new BeeperError(res.status === 404 ? "방을 찾을 수 없어요." : `Beeper가 받지 않았어요 (${res.status}).`);
}
