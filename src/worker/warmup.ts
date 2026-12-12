import { createHash } from "node:crypto";
import { verifyAuthenticationResponse } from "@simplewebauthn/server";
import { verifySignature } from "@simplewebauthn/server/helpers";

/**
 * 로그인 검증 코드를 Worker가 뜰 때 미리 한 번 돌려 둔다.
 *
 * 새로 뜬 뒤 첫 로그인의 CPU는 서명 계산이 아니라 처음 부르는 함수들을 준비(컴파일)하는 데 들었다.
 * 뜰 때의 CPU는 요청당 10ms와 따로 세므로(시작 한도 1초) 그 준비를 여기로 옮긴다.
 *
 * 로그인 판단과는 아무 관계가 없다: 쓰고 버린 열쇠로 만든 고정 예시를 넣고 결과는 버린다. 실패해도 첫 로그인이 느려질 뿐이다.
 */
const bytes = (s: string) => new Uint8Array(Buffer.from(s, "base64url"));
const id = "cEvZ5nmePRMRBQb7lH6V1J27RcaUvRRS98ztCqOl7Fs";
const publicKey = bytes("pQECAyYgASFYIDPl44qOka9wbrhpzBtsnUkMDnrqo5POVi40I47QpwUsIlggE0dpCkTXA40UMO-rfwA685lCXeo4Eq7AtTpInzKwshg");
const authenticatorData = "xbG1YZJ5ImE8v6u--JcZwaJ3KeBbyBTKyUVYCoQ-A34FAAAAAA";
const signature = "MEUCIEiDtfAGpezjL4kM175a73b3GSVusuPApQkmfgc1TvYoAiEA4u01TQNVAlSbupiJ_7MyLuv9O2jfqSpoICbMBg2N2f8";
const clientDataJSON =
  "eyJ0eXBlIjoid2ViYXV0aG4uZ2V0IiwiY2hhbGxlbmdlIjoiZDJGeWJYVnciLCJvcmlnaW4iOiJodHRwczovL3dhcm11cC5pbnZhbGlkIiwiY3Jvc3NPcmlnaW4iOmZhbHNlfQ";

export async function warmUpLogin() {
  createHash("sha256").update(id).digest("hex");
  await Promise.allSettled([
    // 요청 밖에서는 비동기 암호 계산이 막힐 수 있어, 서명 풀기까지 가는 두 번째를 따로 부른다
    verifyAuthenticationResponse({
      response: { id, rawId: id, type: "public-key", response: { clientDataJSON, authenticatorData, signature }, clientExtensionResults: {} },
      expectedChallenge: "d2FybXVw",
      expectedOrigin: "https://warmup.invalid",
      expectedRPID: "warmup.invalid",
      credential: { id, publicKey, counter: 0 },
    }),
    (async () => verifySignature({ signature: bytes(signature), data: bytes(authenticatorData), credentialPublicKey: publicKey }))(),
  ]);
}
