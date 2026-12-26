import { spawn } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { z } from "zod";
import type { JobError } from "@/lib/jobs";
import type { AnyRunnerKind } from "./kinds/types";

/**
 * 이 서버의 Claude Code(claude -p)를 한 번 부른다.
 *
 * 거는 제한: 명령 실행·웹·MCP·스킬·사용자 설정을 모두 끄고(--restricted), 도구는 없거나 Read 하나다.
 * Read는 작업 폴더 밖을 읽지 못하고, 밖을 가리키는 링크도 거절된다 (test-cf/runner.test.ts가 넘기는 값을 확인한다).
 */

/** 버전을 적지 않는다: Claude Code를 올리면 최신 Opus로 따라간다 */
const DEFAULT_MODEL = "opus";
const MAX_OUTPUT = 10_000_000;

export type Outcome =
  | { ok: true; result: unknown }
  /** login·limit·stopped는 작업 탓이 아니라 되돌려 놓을 것. detail은 이 서버의 기록에만 남는다 (작업 내용은 넣지 않는다) */
  | { ok: false; why: JobError | "login" | "limit" | "stopped"; detail: string };

/** 실행기의 다른 환경 변수(특히 토큰)는 넘기지 않는다 */
function childEnv() {
  const names = ["PATH", "HOME", "USER", "LANG", "CLAUDE_CONFIG_DIR"];
  return { ...Object.fromEntries(names.flatMap((n) => (process.env[n] ? [[n, process.env[n]]] : []))), DISABLE_AUTOUPDATER: "1" } as unknown as NodeJS.ProcessEnv;
}
const bin = () => process.env.CLAUDE_BIN || "claude";

type Ran = { code: number | null; out: string; err: string; end: "exit" | "timeout" | "stopped" | "toobig" | "spawn" };

/** 시간이 지나거나 멈추라고 하면 자식이 띄운 것까지 함께 끝낸다 */
function run(args: string[], opts: { stdin?: string; cwd?: string; timeoutMs: number; signal?: AbortSignal }): Promise<Ran> {
  return new Promise((done) => {
    const child = spawn(bin(), args, { cwd: opts.cwd, env: childEnv(), stdio: ["pipe", "pipe", "pipe"], detached: true });
    let out = "";
    let err = "";
    let end: Ran["end"] = "exit";
    let hard: NodeJS.Timeout | undefined;
    const kill = (why: Ran["end"]) => {
      if (end !== "exit") return;
      end = why;
      const send = (s: NodeJS.Signals) => {
        try {
          process.kill(-child.pid!, s);
        } catch {}
      };
      send("SIGTERM");
      hard = setTimeout(() => send("SIGKILL"), 5_000);
    };
    const timer = setTimeout(() => kill("timeout"), opts.timeoutMs);
    const onAbort = () => kill("stopped");
    const finish = (code: number | null) => {
      clearTimeout(timer);
      clearTimeout(hard);
      opts.signal?.removeEventListener("abort", onAbort);
      done({ code, out, err, end });
    };
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d: string) => {
      out += d;
      if (out.length > MAX_OUTPUT) kill("toobig");
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (d: string) => void (err = (err + d).slice(0, 2_000)));
    child.on("error", () => {
      end = "spawn";
      finish(null);
    });
    child.on("close", finish);
    // claude가 입력을 다 읽기 전에 끝나도 실행기가 죽지 않게
    child.stdin.on("error", () => {});
    child.stdin.end(opts.stdin ?? "");
    if (opts.signal?.aborted) onAbort();
    opts.signal?.addEventListener("abort", onAbort);
  });
}

/** --output-format json이 내는 것 가운데 보는 칸 */
interface Printed {
  is_error?: boolean;
  subtype?: string;
  stop_reason?: string | null;
  result?: string;
  structured_output?: unknown;
  api_error?: string | null;
  api_error_status?: number | null;
}

function parse(out: string): Printed | null {
  try {
    const v: unknown = JSON.parse(out);
    return typeof v === "object" && v !== null ? (v as Printed) : null;
  } catch {
    return null;
  }
}

const COMMON = ["-p", "--restricted", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence", "--permission-prompts", "none", "--output-format", "json"];

/** claude는 $schema 칸이 있으면 "not a valid JSON Schema"로 거절한다 (2.1.346에서 확인) */
function jsonSchema(schema: z.ZodType) {
  return JSON.stringify({ ...z.toJSONSchema(schema), $schema: undefined });
}

/** Claude가 읽을 폴더의 진짜 자리. 홈이나 그 위를 주면 실행기 토큰 파일과 로그인 정보까지 읽히므로 거절한다 */
function readable(dir: string) {
  const real = realpathSync(dir.replace(/^~(?=\/|$)/, homedir()));
  const toHome = relative(real, realpathSync(homedir()));
  if (!isAbsolute(toHome) && toHome.split("/")[0] !== "..") throw new RangeError("readDir가 홈이거나 그 위");
  return real;
}

export async function askClaude(kind: AnyRunnerKind, input: unknown, signal?: AbortSignal): Promise<Outcome> {
  let cwd: string | undefined;
  let empty: string | undefined;
  let prompt: string;
  try {
    prompt = await kind.prompt(input);
    cwd = kind.readDir ? readable(kind.readDir) : (empty = mkdtempSync(join(tmpdir(), "newb-job-")));
  } catch (e) {
    return { ok: false, why: "crash", detail: `준비 실패: ${e instanceof Error ? e.name : "알 수 없음"}` };
  }
  try {
    const ran = await run(
      [
        ...COMMON,
        "--tools", kind.readDir ? "Read" : "",
        ...(kind.readDir ? ["--allowedTools", "Read(./**)"] : []),
        "--model", kind.model ?? DEFAULT_MODEL,
        "--effort", kind.effort,
        "--system-prompt", kind.system,
        "--json-schema", jsonSchema(kind.schema),
      ],
      // 글은 표준 입력으로 — 명령줄은 이 서버의 다른 프로세스가 볼 수 있다
      { stdin: prompt, cwd, timeoutMs: kind.timeoutSec * 1000, signal },
    );
    if (ran.end === "stopped") return { ok: false, why: "stopped", detail: "실행기가 멈추는 중" };
    if (ran.end === "timeout") return { ok: false, why: "timeout", detail: `${kind.timeoutSec}초 초과` };
    if (ran.end !== "exit") return { ok: false, why: "crash", detail: ran.end === "spawn" ? "claude를 실행할 수 없음" : "출력이 너무 큼" };
    const printed = parse(ran.out);
    const failed = await failure(printed, ran, prompt);
    if (failed) return failed;
    const checked = kind.schema.safeParse(printed!.structured_output);
    if (!checked.success) return { ok: false, why: "format", detail: "결과가 스키마와 다름" };
    try {
      return { ok: true, result: kind.finish ? kind.finish(checked.data, input) : checked.data };
    } catch {
      return { ok: false, why: "format", detail: "결과를 다듬지 못함" };
    }
  } finally {
    if (empty) rmSync(empty, { recursive: true, force: true });
  }
}

/** 결과 없이 끝났을 때(옵션이 틀림 등) 오류 첫 줄. 넘긴 글의 조각이 섞여 있으면 남기지 않는다 */
function errorLine(err: string, prompt: string) {
  const line = err.trim().split("\n")[0].slice(0, 200);
  const leaks = prompt.split("\n").some((l) => l.trim().length >= 4 && line.includes(l.trim().slice(0, 20)));
  return line && !leaks ? ` — ${line}` : "";
}

async function failure(p: Printed | null, { code, err }: Ran, prompt: string): Promise<Extract<Outcome, { ok: false }> | null> {
  if (p?.stop_reason === "refusal") return { ok: false, why: "refused", detail: "Claude가 거절함" };
  if (p && code === 0 && !p.is_error) return null;
  const status = p?.api_error_status ?? null;
  const detail = `종료 ${code}, ${p?.subtype ?? "출력 없음"}, api_error ${p?.api_error ?? "-"} ${status ?? ""}`.trim() + (p ? "" : errorLine(err, prompt));
  if (p?.api_error === "no_credential" || status === 401) return { ok: false, why: "login", detail };
  if (status === 429 || /\b(usage|session|weekly|5-hour|opus) limit\b|hit your limit/i.test(p?.is_error ? (p.result ?? "") : "")) return { ok: false, why: "limit", detail };
  if (p?.subtype === "error_max_structured_output_retries") return { ok: false, why: "format", detail };
  // 로그인이 풀렸을 때의 모양을 다 알지 못한다 → 모르는 실패면 로그인부터 확인한다
  if (!(await loginStatus()).loggedIn) return { ok: false, why: "login", detail };
  return { ok: false, why: "crash", detail };
}

/** 이 서버의 Claude 로그인. 사용량을 쓰지 않는다 */
export async function loginStatus(): Promise<{ loggedIn: boolean; expiresAt: string | null }> {
  const { out } = await run(["auth", "status"], { timeoutMs: 30_000 });
  const s = parse(out) as { loggedIn?: boolean; loginExpiresAt?: string | null } | null;
  const at = s?.loginExpiresAt ? new Date(s.loginExpiresAt) : null;
  return { loggedIn: s?.loggedIn === true, expiresAt: at && !Number.isNaN(at.getTime()) ? at.toISOString() : null };
}

/** 사용 한도가 풀렸는지 가장 작은 질문으로 본다 — 기다리던 작업을 통째로 보내 한도를 쓰지 않게. 아직이면 거절돼 사용량이 들지 않는다 */
export async function limitLifted(signal?: AbortSignal): Promise<boolean> {
  const { out, code } = await run([...COMMON, "--tools", "", "--model", DEFAULT_MODEL, "--effort", "low", "--system-prompt", "한 글자로만 답한다."], { stdin: "1", timeoutMs: 60_000, signal });
  return code === 0 && parse(out)?.is_error === false;
}
