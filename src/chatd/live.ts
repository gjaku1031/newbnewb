import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import type { WorkCommand, WorkEvent, WorkOptions } from "@/lib/workChat";

/**
 * 켜 둔 Claude Code 하나 = 대화 하나. 질문마다 새로 띄우지 않고 같은 프로세스에 한 줄씩 보낸다.
 * 주고받는 모양은 Agent SDK가 쓰는 것과 같다 (stream-json, 2.1.356에서 확인): 질문은 user 줄, 멈추기·명령과 모델 목록·모델 바꾸기는 control_request, 우리 도구는 mcp_message로 온다.
 */

export interface Tool {
  name: string;
  description: string;
  inputSchema: object;
  /** 돌려준 글이 Claude에게 간다 */
  run: (input: Record<string, unknown>, call: { id: string; on: (e: WorkEvent) => void }) => Promise<string>;
}
/** 도구의 이름 앞에 붙는 것 */
export const TOOL_PREFIX = "mcp__newb__";

export interface LiveOptions {
  bin: string;
  env: NodeJS.ProcessEnv;
  cwd: string;
  args: string[];
  tools: Tool[];
}

interface Usage {
  input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  output_tokens?: number;
}
export const contextTokens = (u: Usage) => (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.output_tokens ?? 0);

interface Line {
  type: string;
  is_error?: boolean;
  result?: string;
  api_error_status?: number | null;
  parent_tool_use_id?: string | null;
  message?: { content?: string | { type: string; text?: string }[] };
  event?: { type: string; content_block?: { type: string; name?: string }; delta?: { type: string; text?: string }; message?: { usage?: Usage }; usage?: Usage };
  request_id?: string;
  request?: { subtype: string; message?: { id?: number | string; method: string; params?: Record<string, unknown> } };
  response?: { request_id: string; response?: Reply };
}
interface Reply {
  commands?: RawCommand[];
  models?: RawModel[];
  applied?: { model?: string; effort?: string };
}
interface RawModel {
  value: string;
  resolvedModel?: string;
  displayName: string;
  supportedEffortLevels?: string[];
  overflow?: boolean;
}
export interface RawCommand {
  name: string;
  description?: string;
  argumentHint?: string | string[];
  /** Claude Code에 딸린 명령. 아니면 깔아 둔 스킬 */
  builtin?: boolean;
}

const MINUTES = 10;
const LIMIT = /\b(usage|session|weekly|5-hour|opus) limit\b|hit your limit/i;
const reason = (l: Line | undefined) =>
  l?.api_error_status === 429 || LIMIT.test(l?.result ?? "") ? "Claude 사용 한도를 다 썼어요. 한도가 풀리면 다시 물어보세요."
  : l?.api_error_status === 401 || /not logged in/i.test(l?.result ?? "") ? "서버의 Claude 로그인이 풀렸어요. 다시 로그인해야 해요."
  : "Claude가 답을 마치지 못했어요. 다시 물어보세요.";

interface Turn {
  on: (e: WorkEvent) => void;
  finish: (last?: Line) => void;
  /** 화면에 나간 글이 있는지, 지금 덩어리에서 흘러온 글이 있는지 */
  wrote: boolean;
  streamed: boolean;
  /** 흘러오지 않고 한 번에 온 글 (명령의 결과). 오류일 수 있어 끝날 때 보낸다 */
  whole: string[];
  usage: Usage;
  stopped?: "stopped" | "timeout";
}

export class Live {
  readonly exited: Promise<void>;
  usedAt = Date.now();
  private child: ChildProcess;
  private turn?: Turn;
  private gone = false;
  private asked = 0;
  private replies = new Map<string, (r: Reply) => void>();
  /** 우리가 고른 모델과 effort */
  private picked: { model?: string; effort?: string } = {};
  private readonly hello: Promise<Reply>;

  constructor(private o: LiveOptions) {
    const mcp = o.tools.length ? ["--mcp-config", JSON.stringify({ mcpServers: { newb: { type: "sdk", name: "newb" } } }), "--allowedTools", TOOL_PREFIX.slice(0, -2)] : [];
    this.child = spawn(
      o.bin,
      ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--include-partial-messages", "--verbose", "--strict-mcp-config", "--permission-prompts", "none", ...o.args, ...mcp],
      { cwd: o.cwd, env: o.env, stdio: ["pipe", "pipe", "ignore"], detached: true },
    );
    this.child.stdin!.on("error", () => {});
    this.exited = new Promise((resolve) => {
      const over = () => {
        this.gone = true;
        this.replies.forEach((reply) => reply({}));
        this.replies.clear();
        this.turn?.finish();
        resolve();
      };
      this.child.on("error", over);
      this.child.on("close", over);
    });
    createInterface({ input: this.child.stdout!, crlfDelay: Infinity }).on("line", (raw) => {
      let l: Line;
      try {
        l = JSON.parse(raw) as Line;
      } catch {
        return;
      }
      if (l.type === "control_response") {
        const id = l.response?.request_id ?? "";
        this.replies.get(id)?.(l.response?.response ?? {});
        this.replies.delete(id);
      }
      else if (l.type === "control_request") void this.answer(l);
      else this.read(l);
    });
    this.hello = this.control({ subtype: "initialize", ...(o.tools.length && { sdkMcpServers: ["newb"] }) });
  }

  get pid() {
    return this.child.pid;
  }
  get alive() {
    return !this.gone;
  }

  /** 이 세션에서 쓸 수 있는 명령과 모델, 지금 쓰는 모델과 effort */
  async options(): Promise<WorkOptions & { all: RawCommand[] }> {
    const [{ commands = [], models = [] }, { applied }] = await Promise.all([this.hello, this.control({ subtype: "get_settings" })]);
    const real = models.filter((m) => m.value !== "default");
    return {
      all: commands,
      commands: offered(commands),
      models: real.map((m) => ({ value: m.value, name: m.displayName, efforts: m.supportedEffortLevels ?? [], ...(m.overflow && { old: true }) })),
      model: real.find((m) => m.resolvedModel === applied?.model)?.value,
      effort: applied?.effort,
    };
  }

  /** 이 세션에서만 바꾼다 (설정 파일은 그대로다) */
  pick({ model, effort }: { model?: string; effort?: string }) {
    if (model && model !== this.picked.model) void this.control({ subtype: "set_model", model });
    if (effort && effort !== this.picked.effort) void this.control({ subtype: "apply_flag_settings", settings: { effortLevel: effort } });
    this.picked = { model: model ?? this.picked.model, effort: effort ?? this.picked.effort };
  }

  /** 답이 끝나면 풀린다 */
  ask(content: string | { type: "text"; text: string }[], on: (e: WorkEvent) => void): Promise<void> {
    const command = typeof content === "string" && content.startsWith("/");
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.stop("timeout"), MINUTES * 60_000);
      const turn: Turn = {
        on,
        wrote: false,
        streamed: false,
        whole: [],
        usage: {},
        finish: (last) => {
          if (this.turn !== turn) return;
          this.turn = undefined;
          this.usedAt = Date.now();
          clearTimeout(timer);
          const failed = !last || last.is_error;
          if (!failed && turn.whole.length) this.write(turn, turn.whole.join("\n\n"));
          // /compact처럼 아무 말 없이 끝나는 명령
          if (!failed && command && !turn.wrote) this.write(turn, "마쳤어요.");
          const tokens = contextTokens(turn.usage);
          if (tokens) on({ tokens });
          if (turn.stopped === "timeout") on({ error: `${MINUTES}분이 지나 멈췄어요.` });
          else if (failed && !turn.stopped) on({ error: reason(last) });
          else on({ end: true });
          resolve();
        },
      };
      this.turn = turn;
      if (this.gone) turn.finish();
      else this.send({ type: "user", message: { role: "user", content }, parent_tool_use_id: null });
    });
  }

  /** 답만 멈춘다. 대화는 켜진 채로 있다. 듣지 않으면 끈다 */
  stop(why: "stopped" | "timeout" = "stopped") {
    const { turn } = this;
    if (!turn || turn.stopped) return;
    turn.stopped = why;
    void this.control({ subtype: "interrupt" });
    setTimeout(() => this.turn === turn && this.kill("SIGKILL"), 5_000).unref();
  }

  /** 끈다. 세션 파일을 마저 쓰고 나간다 */
  close(): Promise<void> {
    this.child.stdin!.end();
    const soft = setTimeout(() => this.kill("SIGTERM"), 3_000);
    const hard = setTimeout(() => this.kill("SIGKILL"), 7_000);
    return this.exited.then(() => {
      clearTimeout(soft);
      clearTimeout(hard);
    });
  }

  private kill(s: NodeJS.Signals) {
    try {
      process.kill(-this.child.pid!, s);
    } catch {}
  }
  private control(request: object): Promise<Reply> {
    if (this.gone) return Promise.resolve({});
    const id = `newb-${++this.asked}`;
    this.send({ type: "control_request", request_id: id, request });
    return new Promise((resolve) => this.replies.set(id, resolve));
  }
  private send(o: object) {
    this.child.stdin!.write(`${JSON.stringify(o)}\n`);
  }
  private write(turn: Turn, text: string) {
    turn.on({ text: turn.wrote ? `\n\n${text}` : text });
    turn.wrote = true;
  }

  private read(l: Line) {
    const { turn } = this;
    if (!turn) return;
    if (l.type === "result") return turn.finish(l);
    if (l.parent_tool_use_id) return;
    if (l.type === "assistant") {
      const { content } = l.message ?? {};
      if (!turn.streamed && Array.isArray(content)) turn.whole.push(...content.flatMap((b) => (b.type === "text" && b.text ? [b.text] : [])));
      turn.streamed = false;
      return;
    }
    if (l.type !== "stream_event" || !l.event) return;
    const { type, content_block: block, delta } = l.event;
    if (type === "message_start") turn.usage = { ...l.event.message?.usage };
    else if (type === "message_delta") turn.usage = { ...turn.usage, output_tokens: l.event.usage?.output_tokens ?? turn.usage.output_tokens };
    else if (type === "content_block_start" && block?.type === "tool_use") turn.on({ tool: block.name ?? "" });
    else if (delta?.type === "text_delta" && delta.text) {
      if (turn.streamed) turn.on({ text: delta.text });
      else this.write(turn, delta.text);
      turn.streamed = true;
    }
  }

  /** Claude Code가 우리에게 묻는 것: 우리 도구의 목록과 실행. 그 밖은 거절한다 */
  private async answer({ request_id, request }: Line) {
    const m = request?.message;
    const reply = (response: object) => this.send({ type: "control_response", response: { request_id, ...response } });
    if (request?.subtype !== "mcp_message" || !m) return reply({ subtype: "error", error: "쓸 수 없는 요청" });
    let result: object = {};
    if (m.method === "initialize") result = { protocolVersion: m.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "newb", version: "1" } };
    else if (m.method === "tools/list") result = { tools: this.o.tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) };
    else if (m.method === "tools/call") {
      const { name, arguments: input = {}, _meta } = m.params as { name: string; arguments?: Record<string, unknown>; _meta?: Record<string, unknown> };
      const text = await (this.o.tools.find((t) => t.name === name)?.run(input, { id: String(_meta?.["claudecode/toolUseId"] ?? ""), on: (e) => this.turn?.on(e) }) ?? Promise.resolve("없는 도구다.")).catch(() => "도구를 쓰지 못했다. 그렇다고 말한다.");
      result = { content: [{ type: "text", text }] };
    }
    reply({ subtype: "success", response: { mcp_response: { jsonrpc: "2.0", id: m.id ?? 0, result } } });
  }
}

/** 이 창에서 뜻이 있는 기본 명령. 설정을 바꾸거나 돈이 따로 들거나 터미널에서만 되는 것은 뺀다 */
const BUILTIN: Record<string, string> = {
  clear: "새 대화 시작",
  compact: "앞의 대화를 요약해 자리 비우기",
  context: "대화가 얼마나 찼는지 보기",
  usage: "사용량 보기",
  rename: "대화 이름 바꾸기",
  recap: "지금까지 한 줄로 정리",
};
const offered = (all: RawCommand[]): WorkCommand[] => {
  const hint = (c: RawCommand) => [c.argumentHint ?? []].flat().join(" ");
  const basic = Object.keys(BUILTIN).flatMap((name) => all.filter((c) => c.name === name).map((c) => ({ name, about: BUILTIN[name], hint: name === "clear" ? "" : hint(c) })));
  return [...basic, ...all.filter((c) => !c.builtin).map((c) => ({ name: c.name, about: (c.description ?? "").slice(0, 200), hint: hint(c) }))];
};
