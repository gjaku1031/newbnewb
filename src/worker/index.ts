import { z } from "zod";
import { Id, Slug } from "@/server/validation";
import { authRoute } from "./authRoutes";
import type { Ctx } from "./context";
import { connect } from "./db/client";
import type { Env } from "./env";
import { assertSameOrigin, HttpError, json, rawJson, readJson, readSession } from "./http";
import { page } from "./pages";
import { callRpc } from "./rpc";
import { sessionPasskey } from "./services/auth";
import { settingsDetails } from "./services/settings";
import { sourceText } from "./services/sources";
import { loadHistory, loadWork, loadWorkspace } from "./services/workspace";

/**
 * newb 서버 — 데이터만 다룬다. 화면은 정적 파일(out/)이고 여기서 그리지 않는다.
 * /api/auth/* 말고는 모두 로그인해야 한다 (없는 경로도 로그인 전에는 401).
 */
async function api(c: Ctx, path: string): Promise<Response> {
  const { method } = c.request;
  if (method !== "GET" && method !== "HEAD") assertSameOrigin(c.request, c.env.APP_ORIGIN);

  if (path.startsWith("auth/")) {
    const res = await authRoute(c, path.slice("auth/".length));
    if (res) return res;
  }

  const user = await c.user();
  if (!user) throw new HttpError(401, "로그인이 필요해요");

  if (method === "GET") {
    if (path === "workspace") return rawJson(await loadWorkspace(c.env.DB, !!c.env.ANTHROPIC_API_KEY));
    if (path === "work") return rawJson(await loadWork(c.env.DB));
    const history = /^wiki\/([^/]+)\/revisions$/.exec(path);
    if (history) return rawJson(await loadHistory(c.env.DB, Slug.parse(history[1])));
    const text = /^sources\/([^/]+)\/text$/.exec(path);
    if (text) return sourceText(c.env.DB, Id.parse(text[1]));
    if (path === "settings") return json(await settingsDetails(c.db, c.env, user));
    if (path === "auth/me") return json({ user: { id: "owner", name: "나" } });
  }
  if (method === "POST" && path.startsWith("rpc/")) return json(await callRpc(c, path.slice("rpc/".length), await readJson(c.request), user));
  throw new HttpError(404, "없는 주소예요");
}

function context(request: Request, env: Env): Ctx {
  const db = connect(env.DB);
  let user: ReturnType<Ctx["user"]> | undefined;
  return {
    request,
    env,
    db,
    user: () => (user ??= sessionPasskey(db, readSession(request, env.APP_ORIGIN)).then((passkeyId) => (passkeyId ? { passkeyId } : null))),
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
      console.error("[api] 처리 실패", pathname, error);
      return json({ error: "처리하지 못했어요. 잠시 뒤 다시 시도해 주세요." }, { status: 500 });
    }
  },
};

export default worker;
