// Passkey 등록용 1회 초대 링크 만들기 (첫 Passkey, 또는 로그인할 기기가 하나도 없을 때)
// 로컬: npm run cf:invite   (npm run cf:dev 로 띄운 앱용)
// 링크는 비밀번호처럼 다룬다 — 만든 사람만 보고, 바로 연 뒤 버린다 (한 번 쓰면 끝, 30분 뒤 만료). DB에는 해시만 남는다.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";

const minutes = Math.trunc(Number(process.env.INVITE_MINUTES ?? 30));
if (!(minutes > 0)) throw new Error("INVITE_MINUTES는 1 이상이어야 해요");
const origin = new URL(process.env.APP_ORIGIN ?? "http://localhost:8787").origin;
const token = randomBytes(32).toString("base64url");
const hash = createHash("sha256").update(token).digest("hex");

execFileSync(
  "npx",
  [
    "wrangler", "d1", "execute", "newb", "--local",
    "--command", `insert into auth_invites (token_hash, expires_at) values ('${hash}', strftime('%Y-%m-%d %H:%M:%f', 'now', '+${minutes} minutes'))`,
    ...process.argv.slice(2).filter((a) => a !== "--token-only"),
  ],
  { stdio: ["ignore", "ignore", "inherit"] },
);

if (process.argv.includes("--token-only")) process.stdout.write(token);
else console.log(`\n이 링크를 Passkey를 만들 기기에서 여세요 (${minutes}분 안에, 한 번만):\n\n  ${origin}/?invite=${token}\n`);
