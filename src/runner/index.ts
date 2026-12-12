import { connect } from "./api";
import { askClaude, limitLifted, loginStatus } from "./claude";
import { KINDS } from "./kinds";
import { createRunner } from "./runner";

/**
 * Claude 작업 실행기 — newb에 할 일이 있는지 묻고 이 서버의 claude -p로 처리해 돌려준다. 설명은 docs/JOBS.md
 * NEWB_URL, RUNNER_TOKEN이 있어야 한다. 기록에는 작업 번호·종류·걸린 시간만 남긴다 (작업 내용은 남기지 않는다).
 */
const { NEWB_URL, RUNNER_TOKEN } = process.env;
if (!NEWB_URL || !RUNNER_TOKEN) {
  console.error("NEWB_URL과 RUNNER_TOKEN이 필요해요");
  process.exit(1);
}

const stop = new AbortController();
for (const s of ["SIGTERM", "SIGINT"] as const) process.once(s, () => stop.abort());

const log = (line: string) => console.log(line);
log(`시작: ${new URL(NEWB_URL).origin}, 종류 ${Object.keys(KINDS).join(" ")}`);
await createRunner({ api: connect(NEWB_URL, RUNNER_TOKEN), kinds: KINDS, ask: askClaude, login: loginStatus, limitLifted, log, signal: stop.signal }).run();
log("멈춤");
