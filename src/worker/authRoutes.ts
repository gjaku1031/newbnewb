import { z } from "zod";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import type { Ctx } from "./context";
import { HttpError, json, readJson, readSession, setSession } from "./http";
import * as auth from "./services/auth";

/**
 * Passkey 등록·로그인·로그아웃 (POST /api/auth/…).
 * 로그인 전에 부르는 곳이라 세션을 요구하지 않는다 — 등록은 초대나 세션, 로그인은 Passkey 서명이 문을 지킨다.
 * 실패 이유는 { ok: false, error }로 돌려준다 (화면에 그대로 보여줄 문구).
 */

const ChallengeId = z.string().regex(/^[0-9a-f]{32}$/);
const Invite = z.string().regex(/^[A-Za-z0-9_-]{20,100}$/).optional();
/** 브라우저가 만든 응답 — 형식만 가볍게 보고 나머지는 SimpleWebAuthn이 검증 */
const Credential = z.looseObject({
  id: z.string().min(1).max(1400),
  rawId: z.string().min(1).max(1400),
  type: z.literal("public-key"),
  response: z.looseObject({ clientDataJSON: z.string().max(10_000) }),
  clientExtensionResults: z.looseObject({}),
});
const RegisterStart = z.object({ invite: Invite });
const RegisterFinish = z.object({ challengeId: ChallengeId, response: Credential, invite: Invite });

/** 위의 Credential과 같은 확인을 zod 없이 — 첫 로그인의 CPU를 아끼려고 (서명·도전값·주소는 SimpleWebAuthn이 검증) */
export function parseLoginFinish(body: unknown) {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  const isId = (v: unknown) => typeof v === "string" && v.length >= 1 && v.length <= 1400;
  if (!isObject(body) || typeof body.challengeId !== "string" || !/^[0-9a-f]{32}$/.test(body.challengeId)) return null;
  const r = body.response;
  if (!isObject(r) || !isId(r.id) || !isId(r.rawId) || r.type !== "public-key" || !isObject(r.clientExtensionResults)) return null;
  if (!isObject(r.response) || typeof r.response.clientDataJSON !== "string" || r.response.clientDataJSON.length > 10_000) return null;
  return { challengeId: body.challengeId, response: r as unknown as AuthenticationResponseJSON };
}

/** 로그인 전에도 부를 수 있어 본문을 작게 제한한다 */
const MAX_AUTH_BODY = 64_000;
const BAD_FORMAT = "요청 형식이 올바르지 않아요.";

const routes: Record<string, (c: Ctx) => Promise<Response>> = {
  async "register/start"(c) {
    const { invite } = RegisterStart.parse(await readJson(c.request, MAX_AUTH_BODY));
    return ok(await auth.startRegistration(c.db, auth.relyingParty(c.env.APP_ORIGIN), { ownerSignedIn: await ownerSignedIn(c), invite }));
  },

  async "register/finish"(c) {
    const input = RegisterFinish.parse(await readJson(c.request, MAX_AUTH_BODY));
    const passkeyId = await auth.finishRegistration(c.db, auth.relyingParty(c.env.APP_ORIGIN), {
      challengeId: input.challengeId,
      response: input.response as unknown as RegistrationResponseJSON,
      ownerSignedIn: await ownerSignedIn(c),
      invite: input.invite,
      deviceName: auth.deviceName(c.request.headers.get("User-Agent")),
    });
    // 초대로 등록했으면 바로 그 Passkey로 로그인
    return input.invite === undefined ? ok(null) : sessionStarted(c, await auth.createSession(c.db, passkeyId));
  },

  async "login/start"(c) {
    return ok(await auth.startLogin(c.db, auth.relyingParty(c.env.APP_ORIGIN)));
  },

  async "login/finish"(c) {
    const input = parseLoginFinish(await readJson(c.request, MAX_AUTH_BODY));
    if (!input) throw new auth.AuthError(BAD_FORMAT);
    const { token } = await auth.finishLogin(c.db, auth.relyingParty(c.env.APP_ORIGIN), input);
    return sessionStarted(c, token);
  },

  async logout(c) {
    await auth.deleteSession(c.db, readSession(c.request, c.env.APP_ORIGIN));
    return ok(null, setSession(c.env.APP_ORIGIN, null));
  },
};

const ok = (data: unknown, cookie?: string) => json({ ok: true, data }, cookie ? { headers: { "Set-Cookie": cookie } } : {});

const sessionStarted = (c: Ctx, token: string) => ok(null, setSession(c.env.APP_ORIGIN, token, auth.SESSION_DAYS * 24 * 60 * 60));

const ownerSignedIn = async (c: Ctx) => (await c.user())?.role === "owner";

/** study로 로그인한 채로도 부를 수 있는 것. 여기 없으면 막힌다 (Passkey 등록은 주인이거나 로그인 전에 초대로만) */
const STUDY_CAN = new Set(["login/start", "login/finish", "logout"]);
export const AUTH_PATHS = Object.keys(routes);

/** 이 경로가 아니면 undefined */
export async function authRoute(c: Ctx, path: string): Promise<Response | undefined> {
  if (c.request.method !== "POST" || !Object.hasOwn(routes, path)) return undefined;
  if (!STUDY_CAN.has(path) && (await c.user())?.role === "study") throw new HttpError(403, "쓸 수 없는 주소예요");
  try {
    return await routes[path](c);
  } catch (error) {
    if (error instanceof auth.AuthError) return json({ ok: false, error: error.message });
    if (error instanceof z.ZodError) return json({ ok: false, error: BAD_FORMAT });
    throw error;
  }
}
