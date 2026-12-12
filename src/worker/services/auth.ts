import { createHash, randomBytes } from "node:crypto";
import { and, count, desc, eq, gt, isNull, sql } from "drizzle-orm";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isRole, type Role } from "@/lib/role";
import { authInvites, authSessions, passkeys } from "../db/schema";
import type { SessionUser } from "../context";
import { statement, type Db } from "../db/client";
import { inSeconds, inSecondsSql, NOW, NOW_SQL } from "../db/time";

/**
 * Passkey 로그인 (1인용).
 * - 첫 Passkey는 CLI(npm run cf:invite)로 만든 1회용 초대로만 등록한다 — 공개 주소라 아무나 먼저 등록하지 못하게
 * - 그 뒤 기기 추가는 주인(owner)이 로그인한 상태에서
 * - Passkey의 권한(owner·study)은 초대를 만들 때 정해져 DB에 있고, 등록하는 쪽이 보낸 값은 쓰지 않는다
 * - 세션은 쿠키에 무작위 값, DB에는 그 SHA-256만 저장
 *
 * 로그인과 세션 확인은 SQL을 직접 쓴다. Worker가 새로 뜬 뒤 첫 로그인에서 가장 큰 몫이 서명 검증이 아니라
 * drizzle로 문장을 조립하는 코드의 첫 실행이었다 (npm run measure:cf:login). 왕복도 시작 1번, 마침 2번으로 묶는다.
 */

export class AuthError extends Error {}

/** WebAuthn 신뢰 당사자: APP_ORIGIN(예: https://newb.maekr.cloud)에서 정한다 */
export interface RelyingParty {
  id: string;
  origin: string;
  name: string;
}

export function relyingParty(appOrigin: string | undefined): RelyingParty {
  if (!appOrigin) throw new AuthError("서버에 APP_ORIGIN이 설정되지 않았어요");
  const url = new URL(appOrigin);
  return { id: url.hostname, origin: url.origin, name: "newb" };
}

export const SESSION_DAYS = 30;
const CHALLENGE_MINUTES = 5;
/** 살아 있는 도전값이 이보다 많으면 새로 만들지 않는다 (공개 주소에서 DB를 채우는 요청 막기) */
const MAX_LIVE_CHALLENGES = 100;
/**
 * 권한마다 사용자 핸들이 하나다 — 같은 기기에 같은 핸들로 다시 만들면 예전 Passkey를 덮어쓴다.
 * 둘이 기기나 키체인을 함께 써도 공부용 Passkey가 주인 것을 덮지 않게 나눈다.
 */
const ACCOUNT: Record<Role, { handle: Uint8Array<ArrayBuffer>; name: string }> = {
  owner: { handle: new TextEncoder().encode("newb-owner"), name: "newb" },
  study: { handle: new TextEncoder().encode("newb-study"), name: "newb 공부" },
};

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

/* ───────── 초대 ───────── */

/** 1회용 초대 토큰 (원래 값은 돌려주기만 하고 DB엔 해시) */
export async function createInvite(db: Db, role: Role, minutes = 30) {
  const token = newToken();
  await db.insert(authInvites).values({ tokenHash: sha256(token), role, expiresAt: inSeconds(minutes * 60) });
  return token;
}

/** 아직 쓸 수 있는 초대면 그 초대의 권한 */
async function inviteRole(db: Db, token: string): Promise<Role | null> {
  const [row] = await db
    .select({ role: authInvites.role })
    .from(authInvites)
    .where(and(eq(authInvites.tokenHash, sha256(token)), isNull(authInvites.usedAt), gt(authInvites.expiresAt, NOW)));
  return isRole(row?.role) ? row.role : null;
}

const INVITE_INVALID = "초대 링크가 없거나 이미 쓰였거나 만료됐어요. 서버에서 새 링크를 만들어 주세요.";

/* ───────── 도전값 ───────── */

async function saveChallenge(db: Db, purpose: "register" | "login", challenge: string) {
  const d1 = db.$client;
  const id = randomBytes(16).toString("hex");
  // 세는 것과 넣는 것을 한 문장으로 — 동시에 몰려도 한도를 넘지 않는다
  const [, saved] = await d1.batch([
    d1.prepare(`delete from auth_challenges where expires_at <= ${NOW_SQL}`),
    d1
      .prepare(
        `insert into auth_challenges (id, challenge, purpose, expires_at)
         select ?, ?, ?, ${inSecondsSql(CHALLENGE_MINUTES * 60)} where (select count(*) from auth_challenges) < ${MAX_LIVE_CHALLENGES}`,
      )
      .bind(id, challenge, purpose),
  ]);
  if (saved.meta.changes !== 1) throw new AuthError("요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.");
  return id;
}

/** 도전값을 꺼내면서 지우는 문장 — 한 문장이라 같은 응답이 동시에 두 번 와도 한쪽만 값을 받는다 */
const takeChallenge = (db: Db, id: string, purpose: "register" | "login") =>
  db.$client
    .prepare(`delete from auth_challenges where id = ? and purpose = ? and expires_at > ${NOW_SQL} returning challenge`)
    .bind(id, purpose);

const CHALLENGE_GONE = "시간이 지났어요. 처음부터 다시 시도해 주세요.";

/* ───────── 등록 ───────── */

export interface Started<T> {
  challengeId: string;
  options: T;
}

/**
 * 누가 등록하는지. 초대가 있으면 로그인과 상관없이 초대를 따른다 — 주인이 로그인한 기기에서 공부용 초대를 열어도 owner가 되지 않게.
 * 초대가 없으면 주인이 자기 기기를 더하는 것이다.
 */
export interface Registrant {
  ownerSignedIn: boolean;
  invite?: string;
}

async function registrantRole(db: Db, by: Registrant): Promise<Role> {
  const role = by.invite !== undefined ? await inviteRole(db, by.invite) : by.ownerSignedIn ? "owner" : null;
  if (!role) throw new AuthError(INVITE_INVALID);
  return role;
}

export async function startRegistration(
  db: Db,
  rp: RelyingParty,
  by: Registrant,
): Promise<Started<PublicKeyCredentialCreationOptionsJSON>> {
  const role = await registrantRole(db, by);
  const existing = await db.select({ id: passkeys.id, transports: passkeys.transports }).from(passkeys).where(eq(passkeys.role, role));
  const options = await generateRegistrationOptions({
    rpName: rp.name,
    rpID: rp.id,
    userName: ACCOUNT[role].name,
    userDisplayName: ACCOUNT[role].name,
    userID: ACCOUNT[role].handle,
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports ?? undefined })),
    // 아이디 없이 로그인하려면 기기에 저장되는 Passkey여야 하고, 유일한 로그인 수단이라 본인 확인(생체·PIN)을 요구
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  return { challengeId: await saveChallenge(db, "register", options.challenge), options };
}

/** 등록 확인 → Passkey 저장 (초대로 등록했으면 초대를 쓴 것으로). 새 Passkey id를 돌려준다 */
export async function finishRegistration(
  db: Db,
  rp: RelyingParty,
  input: { challengeId: string; response: RegistrationResponseJSON; deviceName: string } & Registrant,
) {
  await registrantRole(db, input);
  const challenge = await takeChallenge(db, input.challengeId, "register").first<string>("challenge");
  if (!challenge) throw new AuthError(CHALLENGE_GONE);

  const result = await verifyRegistrationResponse({
    response: input.response,
    expectedChallenge: challenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.id,
    requireUserVerification: true,
  }).catch((error: unknown) => {
    console.warn("[auth] 등록 확인 실패", error instanceof Error ? error.message : error);
    return null;
  });
  if (!result?.verified) throw new AuthError("Passkey를 확인하지 못했어요. 다시 시도해 주세요.");

  const { credential, credentialDeviceType, credentialBackedUp } = result.registrationInfo;
  if (credential.id.length > 255) throw new AuthError("이 Passkey는 쓸 수 없어요 (ID가 너무 길어요).");

  await savePasskey(
    db,
    {
      id: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString("base64url"),
      counter: credential.counter,
      transports: credential.transports ?? null,
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      name: input.deviceName.slice(0, 100),
    },
    input.invite ?? null,
  );
  return credential.id;
}

type NewPasskey = Omit<typeof passkeys.$inferInsert, "createdAt" | "lastUsedAt" | "role">;

/**
 * Passkey 저장. 초대가 없으면(null) 주인이 자기 기기를 더하는 것이라 owner다 — 부르기 전에 주인인지 확인해야 한다.
 * 초대로 등록하면 초대를 쓴 것으로 표시하는 것과 저장이 함께 되거나 함께 안 되고, 권한은 초대 줄에서 그대로 옮겨진다.
 *
 * batch는 순서대로, 다른 쓰기가 끼어들지 않고 돈다. 첫 문장이 아직 안 쓴 초대에만 이 시도의 표(claim)를 남기고,
 * 둘째 문장은 그 표가 남았을 때만 Passkey를 넣는다 → 같은 초대가 동시에 두 번 와도 하나만 저장된다.
 * 둘째 문장이 오류(이미 있는 Passkey)면 첫 문장도 되돌아가 초대는 그대로 남는다.
 */
export async function savePasskey(db: Db, passkey: NewPasskey, invite: string | null) {
  if (invite === null) {
    await db.insert(passkeys).values({ ...passkey, role: "owner", lastUsedAt: NOW });
    return;
  }
  const tokenHash = sha256(invite);
  const claim = randomBytes(16).toString("hex");
  const [, saved] = await db.batch([
    db
      .update(authInvites)
      .set({ usedAt: NOW, claim })
      .where(and(eq(authInvites.tokenHash, tokenHash), isNull(authInvites.usedAt), gt(authInvites.expiresAt, NOW))),
    statement(db, sql`insert into ${passkeys} (id, public_key, counter, transports, device_type, backed_up, name, role, last_used_at)
      select ${passkey.id}, ${passkey.publicKey}, ${passkey.counter ?? 0}, ${passkey.transports ? JSON.stringify(passkey.transports) : null},
        ${passkey.deviceType}, ${passkey.backedUp ? 1 : 0}, ${passkey.name}, role, ${NOW}
      from ${authInvites} where token_hash = ${tokenHash} and claim = ${claim}`),
  ]);
  if (saved.meta.changes !== 1) throw new AuthError(INVITE_INVALID);
}

/* ───────── 로그인 ───────── */

export async function startLogin(db: Db, rp: RelyingParty): Promise<Started<PublicKeyCredentialRequestOptionsJSON>> {
  // allowCredentials를 비워 두면 기기가 이 사이트의 Passkey를 골라 준다 (아이디 입력 없음)
  const options = await generateAuthenticationOptions({ rpID: rp.id, userVerification: "required" });
  return { challengeId: await saveChallenge(db, "login", options.challenge), options };
}

interface PasskeyRow {
  id: string;
  public_key: string;
  counter: number;
  transports: string | null;
}

/** 로그인 확인 → 새 세션. 쿠키에 넣을 token은 여기서만 나오고 DB에는 해시만 남는다 */
export async function finishLogin(
  db: Db,
  rp: RelyingParty,
  input: { challengeId: string; response: AuthenticationResponseJSON },
) {
  const d1 = db.$client;
  const [taken, found] = await d1.batch([
    takeChallenge(db, input.challengeId, "login"),
    d1.prepare("select id, public_key, counter, transports from passkeys where id = ?").bind(input.response.id),
  ]);
  const challenge = (taken.results[0] as { challenge: string } | undefined)?.challenge;
  if (!challenge) throw new AuthError(CHALLENGE_GONE);
  const pk = found.results[0] as PasskeyRow | undefined;
  if (!pk) throw new AuthError("등록되지 않은 Passkey예요. 다른 Passkey를 고르거나 설정에서 이 기기를 추가해 주세요.");

  const result = await verifyAuthenticationResponse({
    response: input.response,
    expectedChallenge: challenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.id,
    credential: {
      id: pk.id,
      publicKey: new Uint8Array(Buffer.from(pk.public_key, "base64url")),
      counter: pk.counter,
      transports: pk.transports ? JSON.parse(pk.transports) : undefined,
    },
    requireUserVerification: true,
  }).catch((error: unknown) => {
    console.warn("[auth] 로그인 확인 실패", error instanceof Error ? error.message : error);
    return null;
  });
  if (!result?.verified) throw new AuthError("Passkey를 확인하지 못했어요. 다시 시도해 주세요.");

  const { newCounter, credentialBackedUp } = result.authenticationInfo;
  const session = newSession(db, pk.id);
  await d1.batch([
    d1.prepare(`update passkeys set counter = ?, backed_up = ?, last_used_at = ${NOW_SQL} where id = ?`).bind(newCounter, credentialBackedUp ? 1 : 0, pk.id),
    ...session.statements,
  ]);
  return { passkeyId: pk.id, token: session.token };
}

/* ───────── 세션 ───────── */

function newSession(db: Db, passkeyId: string) {
  const token = newToken();
  const statements = [
    db.$client.prepare(`delete from auth_sessions where expires_at <= ${NOW_SQL}`),
    db.$client
      .prepare(`insert into auth_sessions (id_hash, passkey_id, expires_at) values (?, ?, ${inSecondsSql(SESSION_DAYS * 24 * 60 * 60)})`)
      .bind(sha256(token), passkeyId),
  ];
  return { token, statements };
}

export async function createSession(db: Db, passkeyId: string) {
  const { token, statements } = newSession(db, passkeyId);
  await db.$client.batch(statements);
  return token;
}

/** 유효한 세션이면 그 세션을 연 Passkey와 권한. 권한은 요청마다 DB에서 읽고, 모르는 값이면 로그인하지 않은 것으로 본다 */
export async function sessionUser(db: Db, token: string | undefined): Promise<SessionUser | null> {
  if (!token || token.length > 128) return null;
  const row = await db.$client
    .prepare(
      `select p.id, p.role from auth_sessions s join passkeys p on p.id = s.passkey_id
       where s.id_hash = ? and s.expires_at > ${NOW_SQL}`,
    )
    .bind(sha256(token))
    .first<{ id: string; role: string }>();
  return row && isRole(row.role) ? { passkeyId: row.id, role: row.role } : null;
}

export async function deleteSession(db: Db, token: string | undefined) {
  if (!token) return;
  await db.delete(authSessions).where(eq(authSessions.idHash, sha256(token)));
}

/* ───────── Passkey 관리 ───────── */

export interface PasskeyInfo {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  backedUp: boolean;
}

export async function listPasskeys(db: Db): Promise<PasskeyInfo[]> {
  return db
    .select({
      id: passkeys.id,
      name: passkeys.name,
      createdAt: passkeys.createdAt,
      lastUsedAt: passkeys.lastUsedAt,
      backedUp: passkeys.backedUp,
    })
    .from(passkeys)
    .orderBy(desc(passkeys.createdAt));
}

export async function passkeyCount(db: Db, role?: Role) {
  const [{ n }] = await db.select({ n: count() }).from(passkeys).where(role && eq(passkeys.role, role));
  return n;
}

/** 지금 로그인에 쓴 Passkey와 마지막 주인 Passkey는 지울 수 없다 (잠기지 않게). 그 Passkey로 연 세션도 함께 끝난다 */
export async function deletePasskey(db: Db, id: string, currentPasskeyId: string | null) {
  if (id === currentPasskeyId) throw new AuthError("지금 이 로그인에 쓴 Passkey는 지울 수 없어요.");
  // 세는 것과 지우는 것을 한 문장으로 — 두 기기에서 동시에 지워도 하나는 남는다
  const gone = await db
    .delete(passkeys)
    .where(and(eq(passkeys.id, id), sql`(role <> 'owner' or (select count(*) from ${passkeys} where role = 'owner') > 1)`))
    .returning({ id: passkeys.id });
  if (gone.length === 0 && (await passkeyCount(db, "owner")) <= 1) throw new AuthError("마지막 Passkey는 지울 수 없어요.");
}

/** User-Agent로 기기 이름 추정 (Passkey 목록에서 구분하는 용도) */
export function deviceName(userAgent: string | null | undefined) {
  const ua = userAgent ?? "";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Macintosh|Mac OS X/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  if (/CrOS/.test(ua)) return "Chromebook";
  if (/Linux/.test(ua)) return "Linux";
  return "기기";
}
