import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/** 가짜 Claude API. 진짜와 같은 이벤트(SSE)를 보낸다 */

type Mode = { answer: string; every?: number; stop?: string; /** 보낸 토큰, 답의 토큰, 그중 생각한 몫 */ tokens?: [input: number, output: number, thinking: number]; /** 답하기 전에 단계마다 부를 도구 */ looks?: { name: string; input: object }[][]; /** 도구를 부르기 전에 하는 말 */ say?: string } | { status: number; type: string; code?: string } | { breakAfter: string; overloaded?: boolean };

const event = (res: ServerResponse, data: { type: string; [k: string]: unknown }) => res.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fakeAnthropic() {
  let mode: Mode = { answer: "안녕하세요." };
  const calls: { headers: Record<string, unknown>; body: { system: string; messages: { role: string; content: string | { type: string; text: string; cache_control?: object; content?: string; tool_use_id?: string }[] }[]; [k: string]: unknown }; url: string; closedEarly: boolean }[] = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const call = { headers: req.headers, body: JSON.parse(raw), url: req.url!, closedEarly: false };
    calls.push(call);
    const now = mode;
    if ("status" in now) {
      res.writeHead(now.status, { "Content-Type": "application/json", "request-id": "req_fake", "x-should-retry": "false" });
      return res.end(JSON.stringify({ type: "error", error: { type: now.type, message: "비밀 내용이 섞인 오류 글", ...(now.code && { details: { error_code: now.code } }) } }));
    }
    res.on("close", () => (call.closedEarly = !res.writableEnded));
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const [input, output, thinking] = ("tokens" in now && now.tokens) || [300, 200, 0];
    const usage = { input_tokens: input, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
    event(res, { type: "message_start", message: { id: "msg_fake", type: "message", role: "assistant", model: call.body.model, content: [], stop_reason: null, stop_sequence: null, usage } });
    event(res, { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } });
    event(res, { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "c2ln" } });
    event(res, { type: "content_block_stop", index: 0 });
    event(res, { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } });
    const step = (call.body as (typeof calls)[number]["body"]).messages.filter((m) => Array.isArray(m.content) && m.content.some((b) => b.type === "tool_use")).length;
    const looks = "looks" in now ? now.looks?.[step] : undefined;
    const text = looks ? ((now as { say?: string }).say ?? "") : "answer" in now ? now.answer : now.breakAfter;
    for (const piece of text.match(/[^]{1,4}/gu) ?? []) {
      if (res.destroyed) return;
      event(res, { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: piece } });
      if ("every" in now && now.every) await wait(now.every);
    }
    if ("breakAfter" in now) {
      if (now.overloaded) event(res, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } });
      await wait(50);
      return res.destroy();
    }
    event(res, { type: "content_block_stop", index: 1 });
    for (const [i, { name, input }] of (looks ?? []).entries()) {
      event(res, { type: "content_block_start", index: 2 + i, content_block: { type: "tool_use", id: `toolu_${step}_${i}`, name, input: {} } });
      for (const piece of JSON.stringify(input).match(/[^]{1,5}/gu)!) event(res, { type: "content_block_delta", index: 2 + i, delta: { type: "input_json_delta", partial_json: piece } });
      event(res, { type: "content_block_stop", index: 2 + i });
      if (now.every) await wait(now.every * 20);
    }
    event(res, { type: "message_delta", delta: { stop_reason: looks ? "tool_use" : (now.stop ?? "end_turn"), stop_sequence: null }, usage: { input_tokens: null, output_tokens: output, output_tokens_details: { thinking_tokens: thinking } } });
    event(res, { type: "message_stop" });
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    /** startServer의 args에 넣는다 */
    vars: (key = "sk-ant-fake-key") => ["--var", `ANTHROPIC_API_KEY:${key}`, "--var", `ANTHROPIC_BASE_URL:${url}`],
    set: (m: Mode) => void (mode = m),
    calls,
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
