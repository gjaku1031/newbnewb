import { randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { commandOf, SESSION_ID, SPACES, WORK_CHAT_MAX, type SeenMark, type Space, type WorkEvent, type WorkMessage, type WorkSession, type WorkTalk } from "@/lib/workChat";
import { guidePrompt, guideTools, wikiPrompt, wikiTools, wrapPage, wrapTask, type Pages } from "./guide";
import { Live, type Tool } from "./live";
import { listSessions, loadSession, openSessions, removeSession, type Session } from "./sessions";
import { GUIDE, studyTools, wrapSeen } from "./study";

/**
 * 채팅 서버. 이 서버 안(127.0.0.1)에서만 듣고, 밖에서는 newb Worker만 비공개 터널로 온다.
 * 대화마다 Claude Code를 하나 켜 두고 이어 묻는다. 한동안 쓰지 않으면 끄고, 다시 물으면 세션 파일로 이어 켠다.
 * 주소: /work, /study, /guide 아래에 GET /sessions, GET /sessions/<id>, GET /options(명령과 모델), POST /ask {id?, fork?, text, model?, effort?, seen?, task?, page?}, POST /sessions/<id>/stop, DELETE /sessions/<id>
 */
export interface Options {
  token: string;
  /** 세션이 도는 폴더와, Claude Code가 그 폴더의 세션을 적는 폴더 */
  spaces: Record<Space, { cwd: string; sessions: string }>;
  trash: string;
  bin: string;
  env: NodeJS.ProcessEnv;
  /** 책과 위키를 Worker에게 묻는다 */
  newb: { books: (name: string, input: object) => Promise<string>; wiki: (slug: string | null) => Promise<string> };
  /** 위키와 가이드를 쓰는 지침 (docs/WIKI_STYLE.md) */
  style: { guide: string; wiki: string };
  log: (line: string) => void;
  /** 쓰지 않는 대화를 끄기까지 (밀리초) */
  idle?: number;
}

/* 업무: newb-newb 폴더의 파일을 읽고 찾는 도구와, 위키를 읽고 초안을 보이는 우리 도구만 준다 — 고치거나 명령을 돌리지 못한다. 폴더 밖은 물어볼 사람이 없어 저절로 거절된다 */
const SECRETS = ["./.env*", "./.dev.vars*", "./**/*.env", "./**/.env*", "./.private/secrets/**", "./.private/bin/**", "./.wrangler/**", "./.git/**"];
const NOTE = `지금은 newb 앱의 채팅 창에서 이야기하는 중이다. 파일을 읽고 찾을 수만 있고, 고치거나 명령을 돌릴 수는 없다. 코드나 파일을 고쳐 달라고 하면 무엇을 어떻게 고치면 되는지 알려 준다.
창이 좁으니 짧게 답하고, 표 대신 목록을 쓴다(위키 초안 안에서는 지침대로 표를 쓴다). 비밀값(토큰, 키, 비밀번호)은 보여 주지 않는다.`;
const argsOf = (style: Options["style"]): Record<Space, string[]> => ({
  work: ["--tools", "Read,Glob,Grep", "--allowedTools", "Read(./**)", "Glob", "Grep", "--disallowedTools", ...SECRETS.map((p) => `Read(${p})`), "--append-system-prompt", `${NOTE}\n\n${wikiPrompt(style.wiki)}`],
  study: ["--restricted", "--tools", "", "--system-prompt", GUIDE, "--model", "opus", "--effort", "low"],
  guide: ["--restricted", "--tools", "", "--system-prompt", guidePrompt(style.guide), "--model", "opus", "--effort", "medium"],
});

class Refused extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** 켜 둔 대화 하나 */
interface Talk {
  space: Space;
  live: Live;
  /** 답하는 중인 질문 */
  question?: WorkMessage;
  /** task: 이 프로세스에 마지막으로 붙인 업무와 위키, pages·drafted: 업무 채팅이 읽은 위키와 이번에 초안을 보인 글 */
  now: { seen?: SeenMark; looks: number; task?: string; pages: Pages; drafted?: string };
  /** 우리가 마지막으로 쓴 줄. 다른 곳에서 이어 썼으면 다시 켠다 */
  mark?: string;
  timer?: NodeJS.Timeout;
}

/** 동시에 답하는 수와 켜 두는 수 (하나가 메모리를 200MB쯤 쓴다) */
const MAX_ANSWERING = 2;
const MAX_LIVE = 4;
const OPTIONS_MS = 10 * 60_000;

export function createChatServer(o: Options) {
  const ARGS = argsOf(o.style);
  const talks = new Map<string, Talk>();
  const answering = (id: string) => !!talks.get(id)?.question;
  const want = Buffer.from(`Bearer ${o.token}`);
  const allowed = (req: IncomingMessage) => {
    const got = Buffer.from(req.headers.authorization ?? "");
    return got.length === want.length && timingSafeEqual(got, want);
  };
  /** 터미널 등 다른 곳에서 켜 둔 세션인지. 알 수 없으면 모두 그런 것으로 본다 (섞이는 것보다 사본이 낫다) */
  const isOpen = async (): Promise<(id: string) => boolean> => {
    try {
      const found = await openSessions(o.bin, o.env);
      const ours = new Set([...talks.values()].map((t) => t.live.pid));
      const ids = new Set(found.filter((f) => !ours.has(f.pid)).map((f) => f.id));
      return (id) => ids.has(id) && !answering(id);
    } catch {
      return (id) => !talks.has(id);
    }
  };
  const stateOf = (id: string, open: (id: string) => boolean): Pick<WorkSession, "state"> => (answering(id) ? { state: "answering" } : open(id) ? { state: "open" } : {});

  /* ───────── 켜고 끄기 ───────── */

  const known: Partial<Record<Space, { at: number; found: ReturnType<Live["options"]> }>> = {};
  /** 목록만 묻고 끈다. 기본 모델과 effort도 여기서 안다 */
  function optionsOf(space: Space) {
    const had = known[space];
    if (had && Date.now() - had.at < OPTIONS_MS) return had.found;
    const one = new Live({ ...o, cwd: o.spaces[space].cwd, args: [...ARGS[space], "--no-session-persistence"], tools: [] });
    const found = one.options();
    known[space] = { at: Date.now(), found };
    void found.then(({ all }) => {
      if (!all.length) delete known[space];
      return one.close();
    });
    return found;
  }

  async function shut(id: string) {
    const t = talks.get(id);
    if (!t) return;
    clearTimeout(t.timer);
    talks.delete(id);
    await t.live.close();
  }

  async function wake(space: Space, id: string, from: string | undefined, saved: Session | null): Promise<Talk> {
    const had = talks.get(id);
    if (had?.live.alive && (!had.mark || had.mark === saved?.last)) return had;
    await shut(id);
    const idle = [...talks].filter(([, t]) => !t.question).sort(([, a], [, b]) => a.live.usedAt - b.live.usedAt);
    if (talks.size >= MAX_LIVE && idle.length) await shut(idle[0][0]);
    const now: Talk["now"] = { looks: 0, pages: new Map() };
    const tools: Tool[] = space === "study" ? studyTools(o.newb.books, now) : space === "guide" ? guideTools(now) : wikiTools(o.newb.wiki, now);
    const session = !from ? ["--session-id", id] : from === id ? ["--resume", id] : ["--resume", from, "--fork-session", "--session-id", id];
    const talk: Talk = { space, now, live: new Live({ ...o, cwd: o.spaces[space].cwd, args: [...ARGS[space], ...session], tools }) };
    talks.set(id, talk);
    void talk.live.exited.then(() => talks.get(id) === talk && !talk.question && talks.delete(id));
    return talk;
  }

  /* ───────── 주소마다 ───────── */

  async function read(space: Space, id: string): Promise<WorkTalk> {
    const [s, open] = [await loadSession(o.spaces[space].sessions, id), await isOpen()];
    const now = talks.get(id)?.space === space ? talks.get(id)?.question : undefined;
    if (!s && !now) throw new Refused(404, "없는 대화예요. 지웠을 수 있어요.");
    const messages: WorkMessage[] = [...(s?.messages ?? [])];
    // 아직 파일에 적히지 않은 질문
    if (now && messages.findLast((m) => m.role === "user")?.text !== now.text) messages.push(now);
    return { id, title: s?.title || now?.text.slice(0, 80) || "", at: s?.at ?? new Date().toISOString(), messages, ...(s?.cut && { cut: true }), ...(s?.tokens && { tokens: s.tokens }), ...stateOf(id, open) };
  }

  async function start(space: Space, req: IncomingMessage, res: ServerResponse) {
    const body = await readJson(req);
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const from = typeof body.id === "string" ? body.id : undefined;
    const fork = body.fork === true;
    const { mark, text: about } = (body.seen ?? {}) as { mark?: SeenMark; text?: string };
    if (!text || text.length > WORK_CHAT_MAX) throw new Refused(400, "보낼 글을 확인해 주세요.");
    const command = commandOf(text);
    if (command) {
      const { all, commands } = await optionsOf(space);
      if (command === "model" || command === "effort") throw new Refused(400, "모델과 effort는 입력칸 아래에서 골라 주세요.");
      if (command === "clear" || (all.some((c) => c.name === command) && !commands.some((c) => c.name === command))) throw new Refused(400, `/${command}는 여기서 쓸 수 없는 명령이에요.`);
    }
    let saved: Session | null = null;
    if (from !== undefined) {
      if (answering(from)) throw new Refused(409, "앞의 질문에 답하는 중이에요.");
      saved = SESSION_ID.test(from) ? await loadSession(o.spaces[space].sessions, from) : null;
      if (!saved) throw new Refused(404, "없는 대화예요. 지웠을 수 있어요.");
      if (!fork && (await isOpen())(from)) throw new Refused(409, "다른 곳에서 열려 있는 대화예요. 사본으로 이어 가세요.");
    }
    if ([...talks.values()].filter((t) => t.question).length >= MAX_ANSWERING) throw new Refused(429, "다른 대화 두 개가 답하는 중이에요. 잠시 뒤 다시 물어보세요.");

    const id = from && !fork ? from : randomUUID();
    const began = Date.now();
    const talk = await wake(space, id, from, saved);
    const word = (v: unknown) => (typeof v === "string" && /^[\w.[\]-]{1,60}$/.test(v) ? v : undefined);
    talk.live.pick({ model: word(body.model), effort: word(body.effort) });
    if (talk.question) throw new Refused(409, "앞의 질문에 답하는 중이에요.");
    clearTimeout(talk.timer);
    const seen = command ? undefined : mark;
    talk.question = { role: "user", text, ...(seen && { seen }) };
    talk.now.seen = seen;
    talk.now.looks = 0;
    talk.now.drafted = undefined;

    res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
    const write = (e: WorkEvent) => void (res.writable && res.write(`${JSON.stringify(e)}\n`));
    write({ id });
    // 도구를 쓰는 동안 조용해도 터널이 끊지 않게. 받던 화면이 닫혀도 답은 끝까지 하고 세션에 남는다
    const beat = setInterval(() => res.writable && res.write("\n"), 10_000);
    res.on("close", () => clearInterval(beat));
    // 업무와 위키는 처음과, 그 사이 바뀌었을 때만 붙인다
    const task = space === "guide" && !command && typeof body.task === "string" && body.task !== talk.now.task ? body.task : undefined;
    if (task) talk.now.task = task;
    // 명령은 한 덩어리 글이어야 알아듣는다
    const page = space === "work" && !command && typeof body.page === "string" && /^[a-z0-9-]{1,128}$/.test(body.page) ? body.page : undefined;
    const before = task ? wrapTask(task) : page ? wrapPage(page) : seen && wrapSeen(seen, about ?? "");
    const content = before ? [before, text].map((t) => ({ type: "text" as const, text: t })) : text;
    await talk.live.ask(content, (e) => {
      write(e);
      if ("error" in e) o.log(`${id.slice(0, 8)} 실패: ${e.error}`);
    });
    talk.question = undefined;
    clearInterval(beat);
    res.end();
    o.log(`${space} ${id.slice(0, 8)} ${from ? (fork ? "사본" : "이어서") : "새로"} ${Math.round((Date.now() - began) / 1000)}초`);
    if (!talk.live.alive) return void (talks.get(id) === talk && talks.delete(id));
    talk.mark = undefined;
    talk.timer = setTimeout(() => void shut(id), o.idle ?? 15 * 60_000);
    talk.timer.unref();
    // 세션 파일을 다 쓴 뒤의 마지막 줄을 기억한다
    setTimeout(() => {
      if (!talk.question) void loadSession(o.spaces[space].sessions, id).then((s) => !talk.question && (talk.mark = s?.last));
    }, 1_000).unref();
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    if (!allowed(req)) throw new Refused(401, "허락되지 않은 요청이에요.");
    const [, name, path] = /^\/([a-z]+)(\/.*)$/.exec(new URL(req.url!, "http://x").pathname) ?? [];
    const space = SPACES.find((n) => n === name);
    if (!space) throw new Refused(404, "없는 주소예요.");
    const { sessions } = o.spaces[space];
    const json = (body: unknown) => void res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(body));
    if (req.method === "GET" && path === "/options") {
      const { commands, models, model, effort } = await optionsOf(space);
      if (!models.length) throw new Refused(503, "Claude가 켜지지 않았어요. 잠시 뒤 다시 해 주세요.");
      return json({ commands, models, model, effort });
    }
    if (req.method === "GET" && path === "/sessions") {
      const [list, open] = await Promise.all([listSessions(sessions), isOpen()]);
      return json(list.map(({ id, title, at }): WorkSession => ({ id, title, at, ...stateOf(id, open) })));
    }
    if (req.method === "POST" && path === "/ask") return start(space, req, res);
    const [, id, stop] = /^\/sessions\/([0-9a-f-]{36})(\/stop)?$/.exec(path) ?? [];
    if (!id || !SESSION_ID.test(id) || (talks.has(id) && talks.get(id)!.space !== space)) throw new Refused(404, "없는 주소예요.");
    if (req.method === "GET" && !stop) return json(await read(space, id));
    if (req.method === "POST" && stop) {
      talks.get(id)?.live.stop();
      return json({ ok: true });
    }
    if (req.method === "DELETE" && !stop) {
      if (answering(id)) throw new Refused(409, "답하는 중인 대화는 지울 수 없어요.");
      if ((await isOpen())(id)) throw new Refused(409, "다른 곳에서 열려 있는 대화는 지울 수 없어요.");
      // 켜 둔 채로 옮기면 끄면서 파일을 다시 만든다
      await shut(id);
      if (!(await removeSession(sessions, o.trash, id))) throw new Refused(404, "없는 대화예요. 이미 지웠을 수 있어요.");
      o.log(`${id.slice(0, 8)} 지움`);
      return json({ ok: true });
    }
    throw new Refused(404, "없는 주소예요.");
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e: unknown) => {
      const [status, error] = e instanceof Refused ? [e.status, e.message] : [500, "처리하지 못했어요. 잠시 뒤 다시 해 주세요."];
      if (!(e instanceof Refused)) o.log(`처리 실패: ${e instanceof Error ? e.message : "알 수 없음"}`);
      if (res.headersSent) res.end();
      else res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify({ error }));
    });
  });
  return { server, stopAll: () => Promise.all([...talks.keys()].map(shut)) };
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = "";
  for await (const chunk of req.setEncoding("utf8")) {
    raw += chunk;
    if (raw.length > 400_000) throw new Refused(413, "글이 너무 길어요.");
  }
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v === "object" && v) return v as Record<string, unknown>;
  } catch {}
  throw new Refused(400, "요청을 읽지 못했어요.");
}
