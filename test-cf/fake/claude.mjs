#!/usr/bin/env node
// 시험용 가짜 claude. FAKE_DIR의 mode에 적힌 대로 답하고, 받은 것을 calls.jsonl에 남긴다.
// 실행기는 환경 변수를 거의 넘기지 않으므로 폴더는 CLAUDE_CONFIG_DIR로 받는다.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.CLAUDE_CONFIG_DIR;
const args = process.argv.slice(2);
const mode = existsSync(join(dir, "mode")) ? readFileSync(join(dir, "mode"), "utf8").trim() : "ok";
const print = (v, code = 0) => {
  process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: code !== 0, ...v }), () => process.exit(code));
};

if (args[0] === "auth") {
  const loggedIn = mode !== "login";
  print({ loggedIn, loginExpiresAt: loggedIn ? "2026-12-25T11:01:22.297Z" : null }, loggedIn ? 0 : 1);
} else {
  let stdin = "";
  for await (const d of process.stdin) stdin += d;
  appendFileSync(join(dir, "calls.jsonl"), `${JSON.stringify({ args, stdin, cwd: process.cwd(), env: Object.keys(process.env) })}\n`);
  const answer = existsSync(join(dir, "answer.json")) ? JSON.parse(readFileSync(join(dir, "answer.json"), "utf8")) : {};
  if (mode === "login") print({ api_error: "no_credential", api_error_status: null, result: "Not logged in · Please run /login" }, 1);
  else if (mode === "expired") print({ api_error: "authentication_error", api_error_status: 401, result: "OAuth token has expired" }, 1);
  else if (mode === "limit") print({ api_error: "rate_limit", api_error_status: 429, result: "You've hit your limit" }, 1);
  else if (mode === "refuse") print({ stop_reason: "refusal", result: "" });
  else if (mode === "overloaded") print({ api_error_status: 529, result: "Overloaded" }, 1);
  else if (mode === "garbage") process.stdout.write("이건 JSON이 아님");
  else if (mode === "badflag" || mode === "leak") process.stderr.write(mode === "leak" ? `Error: bad input: ${stdin}` : "Error: --json-schema is not valid\n자세히", () => process.exit(1));
  else if (mode === "hang") setTimeout(() => {}, 60_000);
  else print({ stop_reason: "end_turn", structured_output: answer, result: JSON.stringify(answer) });
}
