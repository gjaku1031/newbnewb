import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { JOB_ERRORS, RUNNER_STATES } from "@/lib/jobs";
import type { Ctx } from "../context";
import { HttpError, json, rawJson, readJson } from "../http";
import { claimJob, reportJob } from "./queue";

/**
 * 실행기만 쓰는 주소 (/api/runner/*).
 * 로그인 쿠키와 다른 길이다: 여기서는 쿠키를 보지 않고, 실행기 토큰은 여기서만 통한다 (index.ts가 로그인 확인보다 먼저 이리로 보낸다).
 * 브라우저가 붙여 보내는 값이 아니라서 출처 확인은 하지 않는다.
 */

const MIN_TOKEN = 32;
const digest = (s: string) => createHash("sha256").update(s).digest();

function assertRunner(request: Request, token: string | undefined) {
  const given = /^Bearer (\S+)$/.exec(request.headers.get("Authorization") ?? "")?.[1];
  // 토큰을 넣지 않은 서버에서는 아무도 쓸 수 없다
  if (!token || token.length < MIN_TOKEN || !given || !timingSafeEqual(digest(given), digest(token))) throw new HttpError(401, "실행기 토큰이 맞지 않아요");
}

const Claim = z.object({
  kinds: z.record(z.string().max(64), z.number().int().min(30).max(3600)),
  state: z.enum(RUNNER_STATES),
  loginExpiresAt: z.iso.datetime().nullable(),
});
const Token = z.object({ claim: z.uuid() });
const Report = z.union([
  Token.extend({ error: z.enum(JOB_ERRORS) }).strict(),
  Token.extend({ release: z.literal(true) }).strict(),
  Token.extend({ result: z.unknown().refine((v) => v !== undefined) }).strict(),
]);

export async function runnerRoute(c: Ctx, path: string): Promise<Response> {
  assertRunner(c.request, c.env.RUNNER_TOKEN);
  if (c.request.method !== "POST") throw new HttpError(404, "없는 주소예요");
  if (path === "claim") {
    const job = await claimJob(c.db, Claim.parse(await readJson(c.request, 10_000)));
    return job ? rawJson(job) : new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }
  const id = /^jobs\/([A-Za-z0-9_-]{1,64})$/.exec(path)?.[1];
  if (!id) throw new HttpError(404, "없는 주소예요");
  const { body, size } = await readSized(c.request);
  await reportJob(c.db, id, Report.parse(body), size);
  return json({ ok: true });
}

/** 크기는 종류마다 한도가 달라 글자 수를 함께 돌려준다 (Content-Length는 믿지 않는다) */
async function readSized(request: Request) {
  const text = await request.text();
  if (text.length > 2_000_000) throw new HttpError(413, "결과가 너무 커요");
  try {
    return { body: JSON.parse(text) as unknown, size: text.length };
  } catch {
    throw new HttpError(400, "요청 형식이 올바르지 않아요");
  }
}
