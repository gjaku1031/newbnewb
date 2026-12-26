import type { Role } from "@/lib/role";
import { Id, LocalDate } from "@/worker/validation";
import { announce, openLive } from "./announce";
import type { Ctx, SessionUser } from "./context";
import { HttpError, json, rawJson, readJson } from "./http";
import { callRpc, touchesWorkspace } from "./rpc";
import { loadDraft } from "./services/drafts";
import { settingsDetails } from "./services/settings";
import { sourceText } from "./services/sources";
import { loadDay } from "./services/workLog";
import { loadWork, loadWorkspace } from "./services/workspace";
import { studyApi } from "./study";
import { askTalk, deleteTalk, listOptions, listTalks, readTalk, stopTalk } from "./workChat";

/**
 * 로그인해야 쓰는 API 주소 (/api/ 뒤). 로그인 자체는 authRoutes.ts.
 *
 * roles를 적지 않으면 주인(owner)만 쓸 수 있다 — 빠뜨려도 새지 않게.
 * study에게 여는 것은 공부 모듈과 자기 확인뿐이다. 챗봇은 주인의 Claude 구독으로 돌아 주인만 쓴다. 다른 주소에 "study"를 적으면 시험(test-cf/roles.test.ts)이 막는다.
 */
export interface Route {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "*";
  /** "drafts/:id"의 :id는 한 칸, 맨 끝의 *는 나머지 전부 */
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

  { method: "GET", path: "claude/:space/sessions", run: (c, _, space) => listTalks(c, space) },
  { method: "GET", path: "claude/:space/options", run: (c, _, space) => listOptions(c, space) },
  { method: "GET", path: "claude/:space/sessions/:id", run: (c, _, space, id) => readTalk(c, space, id) },
  { method: "DELETE", path: "claude/:space/sessions/:id", run: (c, _, space, id) => deleteTalk(c, space, id) },
  { method: "POST", path: "claude/:space/sessions/:id/stop", run: (c, _, space, id) => stopTalk(c, space, id) },
  { method: "POST", path: "claude/:space/ask", run: (c, user, space) => askTalk(c, user, space) },

  { method: "GET", path: "workspace", run: async (c) => rawJson(await loadWorkspace(c.env.DB)) },
  { method: "GET", path: "work", run: async (c) => rawJson(await loadWork(c.env.DB)) },
  { method: "GET", path: "live", run: (c) => openLive(c) },
  { method: "GET", path: "sources/:id/text", run: async (c, _, id) => sourceText(c.env.DB, Id.parse(id)) },
  {
    method: "GET",
    path: "drafts/:id",
    run: async (c, _, id) => {
      const draft = await loadDraft(c.db, Id.parse(id));
      if (!draft) throw new HttpError(404, "없는 부탁이에요");
      return rawJson(draft);
    },
  },
  { method: "GET", path: "worklogs/:day", run: async (c, _, day) => rawJson(await loadDay(c.db, LocalDate.parse(day))) },
  { method: "GET", path: "settings", run: async (c, user) => json(await settingsDetails(c.db, user)) },
  {
    method: "POST",
    path: "rpc/*",
    run: async (c, user, name) => {
      const result = await callRpc(c, name, await readJson(c.request), user);
      if (touchesWorkspace(name)) announce(c);
      return json(result);
    },
  },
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
