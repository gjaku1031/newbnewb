import type { Role } from "@/lib/role";
import { Id, Slug } from "@/server/validation";
import { chat } from "./chat";
import type { Ctx, SessionUser } from "./context";
import { HttpError, json, rawJson, readJson } from "./http";
import { callRpc } from "./rpc";
import { settingsDetails } from "./services/settings";
import { sourceText } from "./services/sources";
import { loadHistory, loadWork, loadWorkspace } from "./services/workspace";
import { studyApi } from "./study";

/**
 * 로그인해야 쓰는 API 주소 (/api/ 뒤). 로그인 자체는 authRoutes.ts.
 *
 * roles를 적지 않으면 주인(owner)만 쓸 수 있다 — 빠뜨려도 새지 않게.
 * study에게 여는 것은 공부 모듈과 자기 확인, 말풍선 챗봇뿐이다. 다른 주소에 "study"를 적으면 시험(test-cf/roles.test.ts)이 막는다.
 */
export interface Route {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "*";
  /** "wiki/:slug/revisions"의 :slug는 한 칸, 맨 끝의 *는 나머지 전부 */
  path: string;
  roles?: readonly Role[];
  /** params: 경로에서 :이름과 *에 들어온 값 (순서대로) */
  run: (c: Ctx, user: SessionUser, ...params: string[]) => Promise<Response>;
}

const OWNER_ONLY: readonly Role[] = ["owner"];
const EVERYONE: readonly Role[] = ["owner", "study"];

export const ROUTES: readonly Route[] = [
  { method: "GET", path: "auth/me", roles: EVERYONE, run: async (_, user) => json({ user: { role: user.role } }) },
  { method: "*", path: "study/*", roles: EVERYONE, run: (c, user, path) => studyApi(c, path, user) },
  { method: "POST", path: "chat", roles: EVERYONE, run: chat },

  // false: 위키 반영·브리핑·재배치를 Claude가 하는 일은 아직 서버로 옮기지 않았다. API 키는 말풍선 챗봇만 쓰므로 키가 있어도 켜지 않는다
  { method: "GET", path: "workspace", run: async (c) => rawJson(await loadWorkspace(c.env.DB, false)) },
  { method: "GET", path: "work", run: async (c) => rawJson(await loadWork(c.env.DB)) },
  { method: "GET", path: "wiki/:slug/revisions", run: async (c, _, slug) => rawJson(await loadHistory(c.env.DB, Slug.parse(slug))) },
  { method: "GET", path: "sources/:id/text", run: async (c, _, id) => sourceText(c.env.DB, Id.parse(id)) },
  { method: "GET", path: "settings", run: async (c, user) => json(await settingsDetails(c.db, c.env, user)) },
  { method: "POST", path: "rpc/*", run: async (c, user, name) => json(await callRpc(c, name, await readJson(c.request), user)) },
];

const matchers = ROUTES.map((route) => ({
  route,
  pattern: new RegExp(`^${route.path.replace(/:\w+/g, "([^/]+)").replace(/\*$/, "(.+)")}$`),
}));

/** 로그인한 사용자의 요청을 처리한다. 쓸 수 없는 주소는 있는지 없는지도 알려 주지 않는다 (study에게는 모두 403) */
export async function callRoute(c: Ctx, path: string, user: SessionUser): Promise<Response> {
  for (const { route, pattern } of matchers) {
    const found = route.method === "*" || route.method === c.request.method ? pattern.exec(path) : null;
    if (!found) continue;
    if (!(route.roles ?? OWNER_ONLY).includes(user.role)) break;
    return route.run(c, user, ...found.slice(1));
  }
  throw user.role === "owner" ? new HttpError(404, "없는 주소예요") : new HttpError(403, "쓸 수 없는 주소예요");
}
