import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import type { Db } from "@/worker/db/client";
import { guard, isGuardFailure } from "@/worker/db/guard";
import { authChallenges, authInvites, authSessions, passkeys, tags } from "@/worker/db/schema";
import { inSeconds } from "@/worker/db/time";
import * as auth from "@/worker/services/auth";
import { softAuthenticator } from "./authenticator";
import { testDb } from "./d1";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => ({ db, close } = await testDb()));
afterAll(() => close());
beforeEach(async () => {
  await db.batch([db.delete(authSessions), db.delete(authChallenges), db.delete(authInvites), db.delete(passkeys), db.delete(tags)]);
});

const ORIGIN = "https://newb.example.com";
const rp = auth.relyingParty(ORIGIN);
const key = (id: string) => ({ id, publicKey: "AA", counter: 0, deviceType: "multiDevice", backedUp: true, name: id });
const addPasskey = (id: string) => auth.savePasskey(db, key(id), null);
const past = inSeconds(-1);

/** 초대로 등록을 시작해 인증기 응답까지 만든다 (마지막 저장만 남긴 상태) */
async function readyToFinish(invite: string) {
  const device = softAuthenticator(ORIGIN);
  const { challengeId, options } = await auth.startRegistration(db, rp, { ownerSignedIn: false, invite });
  const response = device.register(options.challenge) as unknown as RegistrationResponseJSON;
  return { device, finish: () => auth.finishRegistration(db, rp, { challengeId, response, ownerSignedIn: false, invite, deviceName: "Mac" }) };
}

describe("초대 링크는 한 번만", () => {
  it("서로 다른 기기 둘이 같은 초대로 동시에 등록해도 하나만 성공한다 (30번 되풀이)", async () => {
    for (let i = 0; i < 30; i++) {
      await db.delete(passkeys);
      const invite = await auth.createInvite(db, "owner");
      const [a, b] = [await readyToFinish(invite), await readyToFinish(invite)];
      const results = await Promise.allSettled([a.finish(), b.finish()]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(await auth.passkeyCount(db)).toBe(1);
    }
  });

  it("초대 확인을 이미 통과한 저장 20개가 한꺼번에 와도 하나만 저장된다", async () => {
    // 앞의 초대 확인(읽기)을 모두 통과했다고 치고 저장 단계만 겹친다 — 문을 지키는 건 batch뿐
    const invite = await auth.createInvite(db, "owner");
    const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => auth.savePasskey(db, key(`pk-${i}`), invite)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(auth.AuthError);
    expect(await auth.passkeyCount(db)).toBe(1);
  });

  it("Passkey 저장이 실패하면 초대도 안 쓴 상태로 되돌아간다", async () => {
    await addPasskey("dup");
    const invite = await auth.createInvite(db, "owner");
    await expect(auth.savePasskey(db, key("dup"), invite)).rejects.toThrow();
    const [row] = await db.select().from(authInvites);
    expect(row).toMatchObject({ usedAt: null, claim: null });
    await auth.savePasskey(db, key("new"), invite);
    expect(await auth.passkeyCount(db)).toBe(2);
  });

  it("없거나 만료된 초대는 시작도 저장도 안 된다", async () => {
    await expect(auth.startRegistration(db, rp, { ownerSignedIn: false })).rejects.toThrow("초대 링크");
    await expect(auth.startRegistration(db, rp, { ownerSignedIn: false, invite: "nope" })).rejects.toThrow("초대 링크");
    const invite = await auth.createInvite(db, "owner");
    await db.update(authInvites).set({ expiresAt: past });
    await expect(auth.startRegistration(db, rp, { ownerSignedIn: false, invite })).rejects.toThrow("초대 링크");
    await expect(auth.savePasskey(db, key("x"), invite)).rejects.toThrow("초대 링크");
    expect(await auth.passkeyCount(db)).toBe(0);
  });

  it("DB에는 초대 원문이 아니라 해시만 남는다", async () => {
    const invite = await auth.createInvite(db, "owner");
    const [row] = await db.select().from(authInvites);
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(invite);
  });
});

describe("도전값", () => {
  it("같은 로그인 응답을 동시에 두 번 보내도 한 번만 통과한다", async () => {
    const { device, finish } = await readyToFinish(await auth.createInvite(db, "owner"));
    await finish();
    const { challengeId, options } = await auth.startLogin(db, rp);
    const response = device.login(options.challenge) as unknown as AuthenticationResponseJSON;
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => auth.finishLogin(db, rp, { challengeId, response })));
    expect(results.filter((r) => r.status === "fulfilled").map((r) => r.value.passkeyId)).toEqual([device.id]);
  });

  it("등록용 도전값이나 만료된 도전값으로 로그인할 수 없다", async () => {
    const fake = { id: "x", rawId: "x", type: "public-key", response: {}, clientExtensionResults: {} } as unknown as AuthenticationResponseJSON;
    const reg = await auth.startRegistration(db, rp, { ownerSignedIn: true });
    await expect(auth.finishLogin(db, rp, { challengeId: reg.challengeId, response: fake })).rejects.toThrow("시간이 지났어요");
    const login = await auth.startLogin(db, rp);
    await db.update(authChallenges).set({ expiresAt: past });
    await expect(auth.finishLogin(db, rp, { challengeId: login.challengeId, response: fake })).rejects.toThrow("시간이 지났어요");
  });

  it("한꺼번에 몰려도 살아 있는 도전값은 100개를 넘지 않고, 만료되면 다시 만들 수 있다", async () => {
    const results = await Promise.allSettled(Array.from({ length: 120 }, () => auth.startLogin(db, rp)));
    const refused = results.flatMap((r) => (r.status === "rejected" ? [String(r.reason)] : []));
    expect(new Set(refused)).toEqual(new Set(["Error: 요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요."]));
    expect(refused).toHaveLength(20);
    await db.update(authChallenges).set({ expiresAt: past });
    await auth.startLogin(db, rp);
    expect(await db.select().from(authChallenges)).toHaveLength(1);
  });
});

describe("세션·Passkey 관리", () => {
  it("세션은 해시로만 저장되고, 지우거나 만료되면 끝난다", async () => {
    await addPasskey("a");
    const token = await auth.createSession(db, "a");
    expect(await auth.sessionUser(db, token)).toEqual({ passkeyId: "a", role: "owner" });
    expect(JSON.stringify(await db.select().from(authSessions))).not.toContain(token);
    await db.update(authSessions).set({ expiresAt: past });
    expect(await auth.sessionUser(db, token)).toBeNull();
    const second = await auth.createSession(db, "a");
    await auth.deleteSession(db, second);
    expect(await auth.sessionUser(db, second)).toBeNull();
    expect(await auth.sessionUser(db, undefined)).toBeNull();
  });

  it("Passkey를 지우면 그 세션도 끝나고, 지금 쓰는 것은 못 지운다", async () => {
    await addPasskey("a");
    await addPasskey("b");
    const token = await auth.createSession(db, "b");
    await expect(auth.deletePasskey(db, "a", "a")).rejects.toThrow("지금 이 로그인");
    await auth.deletePasskey(db, "b", "a");
    expect(await auth.sessionUser(db, token)).toBeNull();
    await expect(auth.deletePasskey(db, "a", null)).rejects.toThrow("마지막");
  });

  it("공부용 Passkey가 남아 있어도 마지막 주인 Passkey는 못 지운다. 공부용은 지울 수 있다", async () => {
    await addPasskey("a");
    await auth.savePasskey(db, key("s"), await auth.createInvite(db, "study"));
    expect((await db.select().from(passkeys)).map((p) => [p.id, p.role]).sort()).toEqual([["a", "owner"], ["s", "study"]]);
    await expect(auth.deletePasskey(db, "a", null)).rejects.toThrow("마지막");
    await auth.deletePasskey(db, "s", "a");
    expect(await auth.passkeyCount(db)).toBe(1);
  });

  it("두 기기가 서로를 동시에 지워도 Passkey 하나는 남는다", async () => {
    await addPasskey("a");
    await addPasskey("b");
    await Promise.allSettled([auth.deletePasskey(db, "a", "b"), auth.deletePasskey(db, "b", "a")]);
    expect(await auth.passkeyCount(db)).toBe(1);
  });
});

describe("guard — 2단계에서 FOR UPDATE 대신 쓸 방법", () => {
  it("조건이 거짓이면 batch의 쓰기가 모두 되돌아가고, 참이면 모두 저장된다", async () => {
    const write = (id: string) => db.insert(tags).values({ id, label: id, color: "#000" });
    const failed = await db.batch([write("a"), guard(db, sql`1 = 0`), write("b")]).catch((e: unknown) => e);
    expect(isGuardFailure(failed)).toBe(true);
    expect(await db.select().from(tags)).toHaveLength(0);
    await db.batch([guard(db, sql`1 = 1`), write("a"), write("b")]);
    expect(await db.select().from(tags)).toHaveLength(2);
  });

  it("읽은 뒤 값이 바뀌었으면 쓰지 않는다 — 같은 값을 읽은 10개 중 하나만 성공", async () => {
    await db.insert(tags).values({ id: "t", label: "0", color: "#000" });
    const [read] = await db.select().from(tags);
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        db.batch([
          guard(db, sql`exists (select 1 from ${tags} where id = 't' and label = ${read.label})`),
          db.update(tags).set({ label: `w${i}` }).where(eq(tags.id, "t")),
        ]),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected").every((r) => isGuardFailure(r.reason))).toBe(true);
  });
});
