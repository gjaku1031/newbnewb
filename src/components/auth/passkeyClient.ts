"use client";

import { WebAuthnError, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { post, type Result } from "@/lib/api";

/** 서버에 닿지 못했거나 서버 오류면 안내 문구로 */
const call = <T>(path: string, body?: unknown) =>
  post<Result<T>>(`auth/${path}`, body).catch((error: unknown): Result<T> => {
    console.error(error);
    return { ok: false, error: "처리하지 못했어요. 잠시 뒤 다시 시도해 주세요." };
  });

/** 브라우저 쪽 실패를 사람이 읽을 말로 */
function browserError(error: unknown) {
  if (error instanceof WebAuthnError) {
    if (error.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") return "이 기기에는 이미 Passkey가 있어요.";
    if (error.code === "ERROR_CEREMONY_ABORTED") return "취소했어요.";
  }
  if (error instanceof Error && error.name === "NotAllowedError") return "취소했거나 시간이 지났어요. 다시 눌러 주세요.";
  if (error instanceof Error && error.name === "SecurityError") return "이 주소에서는 Passkey를 쓸 수 없어요 (https 주소로 열어 주세요).";
  console.error(error);
  return "Passkey를 쓰지 못했어요. 다시 시도해 주세요.";
}

/** 성공하면 null, 실패하면 안내 문구 */
export async function registerPasskey(invite?: string): Promise<string | null> {
  const begun = await call<{ challengeId: string; options: PublicKeyCredentialCreationOptionsJSON }>("register/start", { invite });
  if (!begun.ok) return begun.error;
  let response;
  try {
    response = await startRegistration({ optionsJSON: begun.data.options });
  } catch (error) {
    return browserError(error);
  }
  const done = await call("register/finish", { challengeId: begun.data.challengeId, response, invite });
  return done.ok ? null : done.error;
}

export async function loginWithPasskey(): Promise<string | null> {
  const begun = await call<{ challengeId: string; options: PublicKeyCredentialRequestOptionsJSON }>("login/start");
  if (!begun.ok) return begun.error;
  let response;
  try {
    response = await startAuthentication({ optionsJSON: begun.data.options });
  } catch (error) {
    return browserError(error);
  }
  const done = await call("login/finish", { challengeId: begun.data.challengeId, response });
  return done.ok ? null : done.error;
}

/** 로그아웃. 성공하면 null */
export async function logout(): Promise<string | null> {
  const done = await call("logout");
  return done.ok ? null : done.error;
}
