import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { isoCBOR } from "@simplewebauthn/server/helpers";

/** 시험용 소프트웨어 인증기 — 브라우저 없이 진짜로 검증되는 Passkey 응답을 만든다 (ES256, attestation none) */
export function softAuthenticator(origin: string) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const id = randomBytes(32);
  const rpIdHash = createHash("sha256").update(new URL(origin).hostname).digest();
  const jwk = publicKey.export({ format: "jwk" });
  const clientData = (type: string, challenge: string) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64url");
  const wrap = (response: Record<string, string>) => ({ id: b64(id), rawId: b64(id), type: "public-key", response, clientExtensionResults: {} });

  return {
    id: b64(id),
    register(challenge: string) {
      const cose = isoCBOR.encode(
        new Map<number, number | Uint8Array>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, new Uint8Array(Buffer.from(jwk.x!, "base64url"))],
          [-3, new Uint8Array(Buffer.from(jwk.y!, "base64url"))],
        ]),
      );
      // UP | UV | AT
      const authData = Buffer.concat([rpIdHash, Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), Buffer.from([0, id.length]), id, cose]);
      const attestation = isoCBOR.encode(
        new Map<string, unknown>([
          ["fmt", "none"],
          ["attStmt", new Map()],
          ["authData", new Uint8Array(authData)],
        ]) as Parameters<typeof isoCBOR.encode>[0],
      );
      return wrap({ clientDataJSON: b64(clientData("webauthn.create", challenge)), attestationObject: b64(attestation) });
    },
    login(challenge: string) {
      const authData = Buffer.concat([rpIdHash, Buffer.from([0x05]), Buffer.alloc(4)]);
      const client = clientData("webauthn.get", challenge);
      const signature = sign("sha256", Buffer.concat([authData, createHash("sha256").update(client).digest()]), privateKey);
      return wrap({ clientDataJSON: b64(client), authenticatorData: b64(authData), signature: b64(signature) });
    },
  };
}
