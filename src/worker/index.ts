import { z } from "zod";
import { authRoute } from "./authRoutes";
import { warmUpChat } from "./chat";
import type { Ctx } from "./context";
import { connect } from "./db/client";
import type { Env } from "./env";
import { assertSameOrigin, HttpError, json, readSession } from "./http";
import { runnerRoute } from "./jobs/runnerApi";
import { describeError } from "./logError";
import { page } from "./pages";
import { callRoute } from "./routes";
import { sessionUser } from "./services/auth";
import { warmUpLogin } from "./warmup";

void warmUpLogin();
void warmUpChat();

/**
 * newb 서버 — 데이터만 다룬다. 화면은 정적 파일(out/)이고 여기서 그리지 않는다.
 * 로그인(authRoutes.ts)과 실행기(jobs/runnerApi.ts) 말고는 모두 로그인해야 하고(없는 경로도 로그인 전에는 401), 누가 쓸 수 있는지는 routes.ts의 표가 정한다.
 */
async function api(c: Ctx, path: string): Promise<Response> {
  // 실행기는 로그인 대신 자기 토큰을 쓴다 — 쿠키도 출처도 보지 않는 따로 난 길
  if (path.startsWith("runner/")) return runnerRoute(c, path.slice("runner/".length));

  const { method } = c.request;
  if (method !== "GET" && method !== "HEAD") assertSameOrigin(c.request, c.env.APP_ORIGIN);

  if (path.startsWith("auth/")) {
    const res = await authRoute(c, path.slice("auth/".length));
    if (res) return res;
  }

  const user = await c.user();
  if (!user) throw new HttpError(401, "로그인이 필요해요");
  return callRoute(c, path, user);
}

function context(request: Request, env: Env): Ctx {
  const db = connect(env.DB);
  let user: ReturnType<Ctx["user"]> | undefined;
  return {
    request,
    env,
    db,
    user: () => (user ??= sessionUser(db, readSession(request, env.APP_ORIGIN))),
  };
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return page(request, env);
    try {
      return await api(context(request, env), pathname.slice("/api/".length));
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, { status: error.status });
      if (error instanceof z.ZodError) return json({ error: "요청 형식이 올바르지 않아요" }, { status: 400 });
      console.error("[api] 처리 실패", pathname, describeError(error));
      return json({ error: "처리하지 못했어요. 잠시 뒤 다시 시도해 주세요." }, { status: 500 });
    }
  },
};

export default worker;
