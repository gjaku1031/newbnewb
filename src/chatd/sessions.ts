import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat, utimes } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { PREVIEW_TOOL } from "@/lib/chat";
import { SESSION_ID, type WorkMessage } from "@/lib/workChat";
import { CHOICE_TOOL, DRAFT_TOOL, isTask, pagesOf, READ_TOOL, SHOWN, toChoices, toDraft, WIKI_TOOL, type Pages } from "./guide";
import { contextTokens, TOOL_PREFIX } from "./live";
import { draftId, readSeen, refuse } from "./study";

/** Claude Code가 세션을 적어 두는 파일(한 줄에 JSON 하나)을 읽는다. 모양은 2.1.356에서 확인 */

export interface Session {
  title: string;
  at: string;
  messages: WorkMessage[];
  cut: boolean;
  tokens?: number;
  /** 마지막 질문이나 도구 결과의 번호. 다른 곳에서 이어 썼는지 알아본다 */
  last?: string;
}

const KEEP = 100;
const MAX_TEXT = 20_000;

interface Block {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string | Block[];
}
interface Row {
  type?: string;
  subtype?: string;
  uuid?: string;
  content?: string;
  isMeta?: boolean;
  isSidechain?: boolean;
  isCompactSummary?: boolean;
  aiTitle?: string;
  customTitle?: string;
  message?: { content?: string | Block[]; usage?: object };
}

/** 명령의 결과. 터미널에서 쓴 것은 색 글자가 섞여 있다 */
const output = (t: string) => /^<local-command-stdout>([\s\S]*)<\/local-command-stdout>/.exec(t)?.[1].replace(/\x1b\[[\d;]*m/g, "").trim();
/** 명령은 '/이름 적은 것'으로. /clear는 앞의 대화가 없는 새 세션의 첫 줄이라 뺀다 */
function command(t: string): string | undefined {
  const name = /^\s*<command-/.test(t) ? /<command-name>\/?([^<]+)</.exec(t)?.[1] : undefined;
  return name && name !== "clear" ? `/${name} ${/<command-args>([\s\S]*?)<\/command-args>/.exec(t)?.[1] ?? ""}`.trim() : undefined;
}

/** 한 줄을 화면에 보일 말로. 알림·도구 결과처럼 프로그램이 넣은 것은 <태그>로 시작한다. pages: 그때까지 붙이거나 읽은 위키 */
function said(row: Row, seen: WorkMessage["seen"], pages: Pages): WorkMessage | undefined {
  const content = row.type === "system" ? (row.content ?? "") : row.message?.content;
  const blocks: Block[] = typeof content === "string" ? [{ type: "text", text: content }] : (content ?? []);
  const texts = blocks.flatMap((b) => (b.type === "text" && b.text ? [b.text] : []));
  if (row.type === "assistant") {
    const made = blocks.find((b) => b.type === "tool_use" && b.name === TOOL_PREFIX + PREVIEW_TOOL);
    const draft = made?.input && !refuse(seen, made.input) ? { id: draftId(made.id ?? ""), place: String(made.input.place), text: String(made.input.text) } : undefined;
    const text = texts.join("\n\n").trim().slice(0, MAX_TEXT);
    const used = (name: string) => blocks.findLast((b) => b.type === "tool_use" && b.name === TOOL_PREFIX + name);
    const shown = used(DRAFT_TOOL);
    const wiki = used(WIKI_TOOL);
    const guide = shown?.input ? toDraft(shown.input, shown.id ?? "", pages) : wiki?.input && toDraft({ wiki: wiki.input }, wiki.id ?? "", pages);
    const choices = toChoices(used(CHOICE_TOOL)?.input ?? {});
    const extra = { ...(draft && { draft }), ...(guide && typeof guide !== "string" && { guide }), ...(choices && { choices }) };
    return text || Object.keys(extra).length ? { role: "assistant", text, ...extra } : undefined;
  }
  const result = texts.map(output).find(Boolean);
  if (result) return { role: "assistant", text: result.slice(0, MAX_TEXT) };
  if (row.type === "system") return;
  const mark = texts.map(readSeen).find(Boolean);
  const text = texts
    .map((t) => command(t) ?? t)
    .filter((t) => !/^\s*(<[a-z가-힣][\w가-힣-]*[ >]|\[Request interrupted|Caveat:)/.test(t))
    .join("\n\n")
    .trim()
    .slice(0, MAX_TEXT);
  return text ? { role: "user", text, ...(mark && { seen: mark }) } : undefined;
}

/** 이 글자가 없는 줄은 풀어 보지 않는다 (큰 세션은 수십 MB이고 대부분 요청 기록이다) */
const WANTED = /"type":"(user|assistant|ai-title|custom-title)"|"subtype":"local_command"/;

export async function readSession(file: string): Promise<Omit<Session, "at">> {
  let title = "";
  let custom = "";
  let first = "";
  let cut = false;
  let tokens: number | undefined;
  let uuid: string | undefined;
  let seen: WorkMessage["seen"];
  /** 업무 가이드는 붙여 온 위키, 업무 채팅은 도구로 읽은 위키 */
  let pages: Pages = new Map();
  const reads = new Set<string>();
  /** 초안의 번호 → 그 자리에 있던 앞의 초안. 보이지 못한 초안이면 되돌린다 */
  const replaced = new Map<string, WorkMessage["guide"]>();
  const messages: WorkMessage[] = [];
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    if (!WANTED.test(line)) continue;
    let row: Row;
    try {
      row = JSON.parse(line) as Row;
    } catch {
      continue; // 쓰는 중인 마지막 줄
    }
    if (row.type === "ai-title") title = row.aiTitle ?? title;
    else if (row.type === "custom-title") custom = row.customTitle ?? custom;
    if (row.isSidechain) continue;
    if (row.type === "user") uuid = row.uuid ?? uuid;
    if (row.type === "assistant" && row.message?.usage) tokens = contextTokens(row.message.usage) || tokens;
    if (!/^(user|assistant|system)$/.test(row.type ?? "") || row.isMeta || row.isCompactSummary) continue;
    for (const b of Array.isArray(row.message?.content) ? row.message.content : []) {
      if (row.type === "user" && b.text && isTask(b.text)) pages = pagesOf(b.text);
      if (b.type === "tool_use" && b.name === TOOL_PREFIX + READ_TOOL) reads.add(b.id ?? "");
      if (b.type !== "tool_result") continue;
      const result = typeof b.content === "string" ? b.content : (b.content?.map((c) => c.text ?? "").join("") ?? "");
      if (reads.has(b.tool_use_id ?? "")) pagesOf(result).forEach((page, slug) => pages.set(slug, page));
      const [made, shown] = [draftId(b.tool_use_id ?? ""), messages.at(-1)];
      if (shown?.guide?.id === made && !result.includes(SHOWN)) shown.guide = replaced.get(made);
    }
    const m = said(row, seen, pages);
    if (!m) continue;
    if (m.role === "user") {
      seen = m.seen;
      if (!m.text.startsWith("/")) first ||= m.text;
    }
    const last = messages.at(-1);
    if (m.guide) replaced.set(m.guide.id, last?.role === "assistant" ? last.guide : undefined);
    // 한 번의 답이 도구를 쓰느라 여러 줄로 나뉘어 있다
    if (last?.role === "assistant" && m.role === "assistant") {
      last.text = [last.text, m.text].filter(Boolean).join("\n\n").slice(-MAX_TEXT);
      last.draft = m.draft ?? last.draft;
      last.guide = m.guide ?? last.guide;
      last.choices = m.choices ?? last.choices;
    } else messages.push(m);
    if (messages.length > KEEP) {
      messages.shift();
      cut = true;
    }
  }
  return { title: (custom || title || first).replace(/\s+/g, " ").slice(0, 80), messages, cut, ...(tokens && { tokens }), ...(uuid && { last: uuid }) };
}

/** 파일이 바뀌지 않았으면 다시 읽지 않는다 */
const cache = new Map<string, { key: string; session: Session }>();

export async function loadSession(dir: string, id: string): Promise<Session | null> {
  const file = join(dir, `${id}.jsonl`);
  const info = await stat(file).catch(() => null);
  if (!info) return null;
  const key = `${info.mtimeMs}:${info.size}`;
  const had = cache.get(id);
  if (had?.key === key) return had.session;
  const session = { ...(await readSession(file)), at: info.mtime.toISOString() };
  cache.set(id, { key, session });
  return session;
}

/** 새로 쓴 것부터. 사람이 한 말이 없는 세션은 뺀다 (이름도 없다) */
export async function listSessions(dir: string): Promise<(Session & { id: string })[]> {
  const names = await readdir(dir).catch(() => []);
  const out: (Session & { id: string })[] = [];
  for (const name of names) {
    const id = name.replace(/\.jsonl$/, "");
    if (id === name || !SESSION_ID.test(id)) continue;
    const session = await loadSession(dir, id);
    if (session?.title) out.push({ id, ...session });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100);
}

const TRASH_DAYS = 30;

/** 바로 지우지 않고 휴지통 폴더로 옮긴다. 30일이 지난 것은 비운다 */
export async function removeSession(dir: string, trash: string, id: string): Promise<boolean> {
  await mkdir(trash, { recursive: true, mode: 0o700 });
  const now = new Date();
  for (const name of await readdir(trash)) {
    const at = await stat(join(trash, name)).catch(() => null);
    if (at && now.getTime() - at.mtimeMs > TRASH_DAYS * 86_400_000) await rm(join(trash, name), { recursive: true, force: true });
  }
  const to = join(trash, `${id}.jsonl`);
  try {
    await rename(join(dir, `${id}.jsonl`), to);
  } catch {
    return false;
  }
  await utimes(to, now, now);
  // 곁에 딸린 폴더(도구 결과 등)
  await rename(join(dir, id), join(trash, id)).then(
    () => utimes(join(trash, id), now, now),
    () => {},
  );
  cache.delete(id);
  return true;
}

/** 지금 켜져 있는 세션들과 그 프로세스 번호. 자주 물어도 5초에 한 번만 본다 */
let open: { at: number; found: Promise<{ id: string; pid?: number }[]> } | undefined;
export function openSessions(bin: string, env: NodeJS.ProcessEnv) {
  if (open && Date.now() - open.at < 5_000) return open.found;
  const found = new Promise<{ id: string; pid?: number }[]>((done, fail) =>
    execFile(bin, ["agents", "--json"], { env, timeout: 15_000, maxBuffer: 5_000_000 }, (error, out) => {
      try {
        if (error) throw error;
        done((JSON.parse(out) as { sessionId?: string; pid?: number }[]).flatMap((s) => (s.sessionId ? [{ id: s.sessionId, pid: s.pid }] : [])));
      } catch (e) {
        fail(e);
      }
    }),
  );
  open = { at: Date.now(), found };
  found.catch(() => (open = undefined));
  return found;
}
