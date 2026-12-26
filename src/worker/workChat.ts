import { z } from "zod";
import { SESSION_ID, SPACES, WORK_CHAT_MAX, type SeenMark } from "@/lib/workChat";
import { examOfQuestion, examOfSubject, whoseOf } from "@/modules/study/exams";
import { roundOf } from "@/modules/study/logic";
import { DONT_KNOW } from "@/modules/study/types";
import { lookUp } from "./books/tools";
import type { Ctx, SessionUser } from "./context";
import type { Env } from "./env";
import { assertToken, HttpError, json, readJson } from "./http";
import { describeNote, describeQuestion } from "./study/describe";
import { QuestionId } from "./study/ids";
import { loadNote, loadQuestions } from "./study/service";
import { describeTask, wikiText } from "./services/wikiTalk";
import { Slug } from "./validation";

/**
 * 채팅: 이 서버(VM)의 Claude Code 세션을 잇는 채팅 서버(src/chatd)로 넘긴다. 주인만 쓴다 (routes.ts).
 * 길: Worker → Workers VPC(CHATD) → Cloudflare Tunnel → 127.0.0.1:23380. 답은 흘러오는 그대로 넘겨 CPU를 쓰지 않는다.
 * 업무 가이드에서는 그 업무와 관련 위키를 붙인다 (services/wikiTalk.ts).
 * 공부 화면에서는 지금 보는 문제나 노트를 여기서 찾아 붙인다. 정답 확인 전인 문제는 정답과 해설 없이 간다 (study/describe.ts).
 */
const ADDRESS = "http://127.0.0.1:23380";
const OFF = "Claude가 도는 서버와 연결되지 않았어요. 잠시 뒤 다시 해 주세요.";

const send = (env: Env, path: string, init: RequestInit) =>
  env.CHATD_URL ? fetch(env.CHATD_URL + path, init) : (env.CHATD!.fetch(ADDRESS + path, init as never) as unknown as Promise<Response>);

async function pass({ env }: Ctx, method: string, space: string, path: string, body?: string): Promise<Response> {
  if (!SPACES.some((s) => s === space)) throw new HttpError(404, "없는 주소예요");
  if (!env.CHAT_TOKEN || !(env.CHATD || env.CHATD_URL)) throw new HttpError(503, "채팅을 아직 연결하지 않았어요.");
  let res: Response;
  try {
    res = await send(env, `/${space}${path}`, { method, body, headers: { Authorization: `Bearer ${env.CHAT_TOKEN}`, "Content-Type": "application/json" } });
  } catch {
    throw new HttpError(502, OFF);
  }
  // 우리 서버의 답은 늘 JSON이다. 아니면 터널이 낸 오류 화면
  const type = res.headers.get("Content-Type") ?? "";
  if (!/json/.test(type) || res.status === 401 || res.status >= 500) {
    await res.body?.cancel();
    throw new HttpError(502, OFF);
  }
  return new Response(res.body, { status: res.status, headers: { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

const checked = (id: string) => {
  if (!SESSION_ID.test(id)) throw new HttpError(404, "없는 대화예요.");
  return id;
};

export const listTalks = (c: Ctx, space: string) => pass(c, "GET", space, "/sessions");
export const listOptions = (c: Ctx, space: string) => pass(c, "GET", space, "/options");
export const readTalk = (c: Ctx, space: string, id: string) => pass(c, "GET", space, `/sessions/${checked(id)}`);
export const deleteTalk = (c: Ctx, space: string, id: string) => pass(c, "DELETE", space, `/sessions/${checked(id)}`);
export const stopTalk = (c: Ctx, space: string, id: string) => pass(c, "POST", space, `/sessions/${checked(id)}/stop`);

const Ask = z.object({
  id: z.string().regex(SESSION_ID).optional(),
  fork: z.boolean().optional(),
  text: z.string().min(1).max(WORK_CHAT_MAX),
  model: z.string().max(60).optional(),
  effort: z.string().max(20).optional(),
  problem: z.object({ id: QuestionId, order: z.array(z.number().int().min(0).max(8)).max(9), picked: z.number().int().min(DONT_KNOW).max(8).nullable() }).strict().optional(),
  task: z.object({ title: z.string().trim().min(1).max(255), detail: z.string().max(20_000), start: z.string().max(20).nullable(), end: z.string().max(20).nullable(), page: z.string().max(128).optional(), id: z.string().max(64).optional(), done: z.boolean().optional(), guide: z.string().max(50_000).optional() }).strict().optional(),
  /** 업무 화면에서 보고 있는 위키 글. 본문은 Claude가 도구로 읽는다 */
  page: Slug.optional(),
  note: z.object({ subject: z.number().int().min(1).max(9999), chapter: z.number().int().min(1).max(99), line: z.string().max(40).nullable() }).strict().optional(),
}).strict();

export async function askTalk(c: Ctx, user: SessionUser, space: string) {
  const { problem, note, task, page, ...ask } = Ask.parse(await readJson(c.request, 300_000));
  const seen = space === "study" ? await readSeen(c, user, problem, note) : undefined;
  return pass(c, "POST", space, "/ask", JSON.stringify({ ...ask, seen, ...(space === "work" && page && { page }), ...(space === "guide" && task && { task: await describeTask(c.db, task) }) }));
}

/** 챗봇의 안내문은 사회복지사 1급을 두고 쓰여 있다. 다른 시험이면 알려 준다 */
const other = (exam: number) => (exam ? "이 자료는 사회복지사 1급이 아닌 다른 시험의 것이다. 그 시험의 공부로 보고 답하고, 사회복지사 이론 책은 찾지 않는다.\n\n" : "");

/** 지금 보는 노트나 문제를 글로. 볼 수 있는 사람은 공부 API(/api/study/*)와 같다 */
async function readSeen(c: Ctx, user: SessionUser, problem?: z.infer<typeof Ask>["problem"], note?: z.infer<typeof Ask>["note"]): Promise<{ mark: SeenMark; text: string } | undefined> {
  if (note) {
    const page = await loadNote(c.env.DB, whoseOf(user.role, examOfSubject(note.subject)), note.subject, note.chapter);
    return { mark: { about: `${note.subject}-${note.chapter}`, name: `${page.title} 노트` }, text: other(examOfSubject(note.subject)) + describeNote(page, note.line) };
  }
  if (!problem) return;
  const { id, order, picked } = problem;
  const [q] = await loadQuestions(c.env.DB, whoseOf(user.role, examOfQuestion(id)), [id]);
  const fits = q && order.length === q.choices.length && q.choices.every((_, i) => order.includes(i)) && (picked ?? 0) < q.choices.length;
  if (!fits) throw new HttpError(404, "보고 있는 문제를 찾지 못했어요. 문제를 빼고 물어보세요.");
  return { mark: { about: id, name: `${roundOf(id)} 문제`, order, ...(picked === null && { open: true }) }, text: other(examOfQuestion(id)) + describeQuestion(q, order, picked) };
}

/** 채팅 서버만 쓰는 주소 (/api/chatd/*): 책 찾기, 위키와 주석 읽기. 읽기만 된다. 로그인 쿠키 대신 채팅 서버의 토큰을 본다 */
const Look = z.object({ name: z.string().max(40), input: z.record(z.string(), z.unknown()) }).strict();
const Page = z.object({ slug: Slug.nullable() }).strict();
export async function chatdRoute(c: Ctx, path: string): Promise<Response> {
  assertToken(c.request, c.env.CHAT_TOKEN);
  if (c.request.method !== "POST" || (path !== "books" && path !== "wiki")) throw new HttpError(404, "없는 주소예요");
  if (path === "wiki") return json({ text: await wikiText(c.db, Page.parse(await readJson(c.request, 1_000)).slug) });
  const { name, input } = Look.parse(await readJson(c.request, 10_000));
  return json({ text: await lookUp(c.env.DB, name, input) });
}
