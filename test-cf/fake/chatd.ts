import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createChatServer } from "@/chatd/server";
import { newbAt } from "@/chatd/study";
import { SPACES, type Space } from "@/lib/workChat";

export const TOKEN = "t".repeat(40);
interface Call {
  pid: number;
  /** 질문을 받았을 때 */
  args: string[];
  content: string | { type: string; text: string }[];
  text: string;
  cwd: string;
  env: string[];
  applied: { model: string; effort: string };
  /** 우리 도구를 불렀을 때 */
  tool?: string;
  result?: string;
}

/** 진짜 채팅 서버를 가짜 claude와 함께 켠다. books: 책을 물을 곳 (Worker가 뜬 뒤에 정해도 된다) */
export async function fakeChat({ idle }: { idle?: number } = {}) {
  const root = mkdtempSync(join(tmpdir(), "chatd-"));
  const dir = (space: Space) => join(root, "sessions", space);
  for (const space of SPACES) for (const d of [dir(space), join(root, space)]) mkdirSync(d, { recursive: true });
  const bin = join(root, "claude.mjs");
  copyFileSync("test-cf/fake/claude-chat.mjs", bin);
  chmodSync(bin, 0o755);
  const logs: string[] = [];
  let newb = "";
  const make = () =>
    createChatServer({
      token: TOKEN, bin, idle, trash: join(root, "trash"), env: { PATH: process.env.PATH } as unknown as NodeJS.ProcessEnv, log: (l) => logs.push(l),
      spaces: { work: { cwd: join(root, "work"), sessions: dir("work") }, study: { cwd: join(root, "study"), sessions: dir("study") }, guide: { cwd: join(root, "guide"), sessions: dir("guide") } },
      style: { guide: "<지침>", wiki: "<위키 지침>" },
      newb: { books: (name, input) => newbAt(newb, TOKEN).books(name, input), wiki: (slug) => newbAt(newb, TOKEN).wiki(slug) },
    });
  let chat = make();
  const listen = (p: number) => new Promise<void>((r) => chat.server.listen(p, "127.0.0.1", r));
  await listen(0);
  const { port } = chat.server.address() as AddressInfo;
  const file = (name: string, body: string | null) => (body === null ? rmSync(join(root, name), { force: true }) : writeFileSync(join(root, name), body));
  const stop = async () => {
    await chat.stopAll();
    chat.server.closeAllConnections();
    await new Promise((r) => chat.server.close(r));
  };
  return {
    root, dir, logs, port, stop,
    url: `http://127.0.0.1:${port}`,
    vars: ["--var", `CHATD_URL:http://127.0.0.1:${port}`, "--var", `CHAT_TOKEN:${TOKEN}`],
    connect: (origin: string) => void (newb = origin),
    restart: () => ((chat = make()), listen(port)),
    /** 터미널에서 켜 둔 세션 */
    open: (id: string | null) => file("open", id),
    offer: (place: string, text: string) => file("offer", JSON.stringify({ place, text })),
    /** 업무 가이드에서 물을 때마다 보일 초안 */
    draft: (draft: object | null) => file("draft", draft && JSON.stringify(draft)),
    /** 업무 채팅에서 물을 때마다 읽을 위키(null은 목록)와 보일 초안. comments를 안 적으면 읽은 주석을 모두 반영한 것으로 */
    wiki: (wiki: { reads: (string | null)[]; draft?: object } | null) => file("wiki", wiki && JSON.stringify(wiki)),
    /** 물을 때마다 보일 고를 답 */
    offerChoices: (choices: string[] | null) => file("choices", choices && JSON.stringify({ choices })),
    answer: (text: string | null) => file("answer", text),
    calls: () => (existsSync(join(root, "calls")) ? readFileSync(join(root, "calls"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Call) : []),
    /** 마지막으로 받은 질문 */
    last() {
      return this.calls().filter((c) => c.content).at(-1)!;
    },
    async close() {
      await stop();
      rmSync(root, { recursive: true, force: true });
    },
  };
}
