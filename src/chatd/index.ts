import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { GUIDE_STYLE, WIKI_STYLE } from "@/runner/kinds/wikiStyle";
import { createChatServer } from "./server";
import { newbAt } from "./study";

/**
 * 채팅 서버를 켠다. CHAT_TOKEN(32자 이상), CHAT_DIR(업무 채팅의 세션이 도는 폴더), NEWB_URL(책과 위키를 물을 newb 주소)이 있어야 한다. 설명은 docs/JOBS.md
 * 기록에는 세션 번호 앞자리와 걸린 시간만 남긴다 (대화는 남기지 않는다).
 */
const { CHAT_TOKEN, CHAT_DIR, NEWB_URL, CHAT_PORT = "23380", CLAUDE_BIN = "claude" } = process.env;
if (!CHAT_TOKEN || CHAT_TOKEN.length < 32 || !CHAT_DIR || !NEWB_URL) {
  console.error("CHAT_TOKEN(32자 이상), CHAT_DIR, NEWB_URL이 필요해요");
  process.exit(1);
}
// 토큰 같은 다른 환경 변수는 Claude에 넘기지 않는다
const env = Object.fromEntries(["PATH", "HOME", "USER", "LANG", "CLAUDE_CONFIG_DIR"].flatMap((n) => (process.env[n] ? [[n, process.env[n]]] : [])));
const config = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
const home = join(homedir(), ".local/share/newb-chatd");
// 공부 챗봇과 업무 가이드의 세션이 업무 세션과 섞이지 않게 빈 폴더에서 돈다
const [study, guide] = ["study", "guide"].map((name) => join(home, name));
for (const dir of [study, guide]) mkdirSync(dir, { recursive: true, mode: 0o700 });
const space = (cwd: string) => ({ cwd, sessions: join(config, "projects", cwd.replace(/[^A-Za-z0-9]/g, "-")) });
const { server, stopAll } = createChatServer({
  token: CHAT_TOKEN,
  spaces: { work: space(CHAT_DIR), study: space(study), guide: space(guide) },
  trash: join(home, "trash"),
  bin: CLAUDE_BIN,
  env: { ...env, DISABLE_AUTOUPDATER: "1" } as unknown as NodeJS.ProcessEnv,
  style: { guide: GUIDE_STYLE, wiki: WIKI_STYLE },
  newb: newbAt(NEWB_URL, CHAT_TOKEN),
  log: (line) => console.log(line),
});
server.listen(Number(CHAT_PORT), "127.0.0.1", () => console.log(`시작: 127.0.0.1:${CHAT_PORT}`));
for (const s of ["SIGTERM", "SIGINT"] as const)
  process.once(s, () => {
    server.close();
    void stopAll().then(() => process.exit(0));
    setTimeout(() => process.exit(0), 8_000).unref();
  });
