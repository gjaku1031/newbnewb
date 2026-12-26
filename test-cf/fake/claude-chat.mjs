#!/usr/bin/env node
/**
 * 채팅 서버가 켜 두는 가짜 claude. 진짜(2.1.356)처럼 한 프로세스가 여러 질문을 차례로 받고, 세션 파일에 한 줄씩 더한다.
 * 곁의 폴더(HOME_DIR)에서 정한다: sessions/<폴더 이름>, calls(받은 것 기록), live/<pid>(켜진 것), open(터미널에서 켠 세션), offer(미리보기로 부를 것), draft(초안으로 보일 것), choices(고를 답으로 보일 것), wiki(읽을 위키와 보일 초안)
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const HOME_DIR = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const value = (f) => args[args.indexOf(f) + 1];
const at = (...p) => join(HOME_DIR, ...p);
mkdirSync(at("live"), { recursive: true });
if (args[0] === "agents") {
  const live = readdirSync(at("live")).map((pid) => ({ pid: Number(pid), sessionId: readFileSync(at("live", pid), "utf8") }));
  console.log(JSON.stringify([...live, ...(existsSync(at("open")) ? [{ pid: 1, sessionId: readFileSync(at("open"), "utf8") }] : [])]));
  process.exit();
}

const sessions = at("sessions", basename(process.cwd()));
const id = args.includes("--session-id") ? value("--session-id") : args.includes("--resume") ? value("--resume") : randomUUID();
const file = join(sessions, `${id}.jsonl`);
if (args.includes("--fork-session")) writeFileSync(file, readFileSync(join(sessions, `${value("--resume")}.jsonl`)));
writeFileSync(at("live", `${process.pid}`), id);
process.on("exit", () => rmSync(at("live", `${process.pid}`), { force: true }));
process.on("SIGTERM", () => process.exit());

const out = (o) => console.log(JSON.stringify({ session_id: id, ...o }));
const ev = (event) => out({ type: "stream_event", event });
const row = (o) => appendFileSync(file, `${JSON.stringify({ uuid: randomUUID(), ...o })}\n`);
const note = (o) => appendFileSync(at("calls"), `${JSON.stringify({ pid: process.pid, ...o })}\n`);
const EFFORTS = ["low", "high"];
const MODELS = [
  { value: "default", resolvedModel: "claude-big-9", displayName: "Default (recommended)", supportedEffortLevels: EFFORTS },
  { value: "big", resolvedModel: "claude-big-9", displayName: "Big 9", supportedEffortLevels: EFFORTS },
  { value: "small", resolvedModel: "claude-small-9", displayName: "Small 9" },
  { value: "claude-big-8", resolvedModel: "claude-big-8", displayName: "Big 8", overflow: true, supportedEffortLevels: [...EFFORTS, "max"] },
];
const COMMANDS = [
  { name: "clear", description: "Start new", builtin: true },
  { name: "compact", description: "Summarize", argumentHint: "<instructions>", builtin: true },
  { name: "context", description: "Show context", builtin: true },
  { name: "config", description: "Set a setting", argumentHint: "key=value", builtin: true },
  { name: "tools:review", description: "글 다듬기 스킬", argumentHint: "[글]" },
];
let applied = { model: "claude-big-9", effort: "high" };
let stopNow = () => {};
let tokens = 1_000;
const waits = new Map();
const control = (request) => new Promise((r) => { const request_id = randomUUID(); waits.set(request_id, r); out({ type: "control_request", request_id, request }); });
const say = (text) => {
  ev({ type: "content_block_start", content_block: { type: "text" } });
  for (const part of text.match(/[\s\S]{1,4}/g) ?? []) ev({ type: "content_block_delta", delta: { type: "text_delta", text: part } });
  out({ type: "assistant", message: { content: [{ type: "text", text }] } });
  row({ type: "assistant", message: { content: [{ type: "text", text }], usage: { input_tokens: tokens, output_tokens: 10 } } });
};
async function tool(name, input) {
  const use = randomUUID();
  ev({ type: "content_block_start", content_block: { type: "tool_use", name: `mcp__newb__${name}` } });
  row({ type: "assistant", message: { content: [{ type: "tool_use", id: use, name: `mcp__newb__${name}`, input }] } });
  await new Promise((r) => setTimeout(r, 150));
  const { mcp_response } = (await control({ subtype: "mcp_message", server_name: "newb", message: { jsonrpc: "2.0", id: 9, method: "tools/call", params: { name, arguments: input, _meta: { "claudecode/toolUseId": use } } } })).response;
  const [{ text }] = mcp_response.result.content;
  note({ tool: name, result: text });
  row({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: use, content: text }] } });
  return text;
}
const finish = (o = {}) => out({ type: "result", is_error: false, ...o });

async function turn(content) {
  const text = typeof content === "string" ? content : content.at(-1).text;
  note({ args, content, text, cwd: process.cwd(), env: Object.keys(process.env), applied });
  out({ type: "system", subtype: "init" });
  if (typeof content === "string" && content === "/context") {
    row({ type: "user", isMeta: true, message: { content: "<local-command-caveat>숨은 글</local-command-caveat>" } });
    row({ type: "user", message: { content: "<command-name>/context</command-name>\n<command-message>context</command-message>\n<command-args></command-args>" } });
    const table = "## Context Usage\n\n| 무엇 | 토큰 |\n|---|---|\n| 대화 | 1.1k |";
    row({ type: "system", subtype: "local_command", content: `<local-command-stdout>${table}</local-command-stdout>` });
    out({ type: "assistant", message: { content: [{ type: "text", text: table }] } });
    return finish();
  }
  row({ type: "user", message: { content } });
  if (text === "한도") return finish({ is_error: true, api_error_status: 429 });
  if (text === "죽어") process.exit(1);
  const big = /^양 (\d+)$/.exec(text);
  if (big) tokens = Number(big[1]);
  ev({ type: "message_start", message: { usage: { input_tokens: tokens, output_tokens: 1 } } });
  const book = /^책 (.+)$/.exec(text);
  if (book) return say(`책에서: ${[await tool("find_in_books", { words: book[1] }), await tool("read_book_pages", { id: 1008 }), await tool("find_in_books", { words: "가" }), await tool("find_in_books", { words: "나" })].map((t) => t.split("\n")[0]).join(" / ")}`), finish();
  if (/넣어/.test(text) && existsSync(at("offer"))) {
    const got = await tool("preview_addition", JSON.parse(readFileSync(at("offer"), "utf8")));
    if (!got.startsWith("미리보기를")) say(`못 넣음: ${got}`);
    return finish();
  }
  if (existsSync(at("choices"))) return say("같은 업무인가요?"), await tool("offer_choices", JSON.parse(readFileSync(at("choices"), "utf8"))), finish();
  if (existsSync(at("wiki"))) {
    const { reads, draft } = JSON.parse(readFileSync(at("wiki"), "utf8"));
    let read = "";
    for (const slug of reads) read = await tool("read_wiki", { slug });
    if (!draft) return say(`읽음: ${read.split("\n")[0]}`), finish();
    const comments = draft.comments ?? [...read.matchAll(/^- \[([\w-]+)\]/gm)].map((m) => m[1]);
    const got = await tool("show_wiki", { ...draft, comments });
    return say(got.includes("초안을 보여 줬다") ? "고쳤어요" : `못 보임: ${got}`), finish();
  }
  if (existsSync(at("draft"))) {
    const got = await tool("show_draft", JSON.parse(readFileSync(at("draft"), "utf8")));
    return say(got.includes("초안을 보여 줬다") ? `정리했어요: ${text.split("\n")[0]}` : `못 보임: ${got}`), finish();
  }
  say("찾아볼게요");
  ev({ type: "content_block_start", content_block: { type: "tool_use", name: "Read" } });
  await new Promise((r) => {
    const t = setTimeout(r, text === "느리게" ? 60_000 : 50);
    stopNow = () => { clearTimeout(t); stopNow = () => {}; finish({ is_error: true, subtype: "error_during_execution" }); };
  });
  stopNow = () => {};
  say(existsSync(at("answer")) ? readFileSync(at("answer"), "utf8") : `답: ${text}`);
  ev({ type: "message_delta", usage: { output_tokens: 10 } });
  finish();
}

createInterface({ input: process.stdin }).on("line", (line) => {
  const o = JSON.parse(line);
  if (o.type === "user") return void turn(o.message.content);
  if (o.type === "control_response") return waits.get(o.response.request_id)?.(o.response);
  const { subtype, model, settings } = o.request;
  const reply = (response) => out({ type: "control_response", response: { subtype: "success", request_id: o.request_id, response } });
  if (subtype === "initialize") reply({ commands: COMMANDS, models: MODELS });
  else if (subtype === "get_settings") reply({ applied: { ...applied } });
  else if (subtype === "set_model") reply({}, (applied = { ...applied, model }));
  else if (subtype === "apply_flag_settings") reply({}, (applied = { ...applied, effort: settings.effortLevel }));
  else if (subtype === "interrupt") reply({}, stopNow());
}).on("close", () => process.exit());
