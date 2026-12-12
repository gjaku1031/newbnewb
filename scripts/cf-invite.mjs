// Passkey 등록용 1회 초대 링크 만들기 (첫 Passkey, 또는 로그인할 기기가 하나도 없을 때)
// 로컬: npm run cf:invite -- --role owner   (npm run cf:dev 로 띄운 앱용)
// 공부만 하는 사람용: npm run cf:invite -- --role study   (권한은 늘 적어야 한다 — 안 적으면 멈춘다)
// 실제 주소용: APP_ORIGIN=https://newb.maekr.cloud npm run cf:invite -- --remote --role owner   (실제 D1에 쓴다)
// 권한은 여기서 정해져 DB에 남고, 링크를 연 사람이 바꿀 수 없다.
// 링크는 비밀번호처럼 다룬다 — 만든 사람만 보고, 바로 연 뒤 버린다 (한 번 쓰면 끝, 30분 뒤 만료). DB에는 해시만 남는다.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";

const minutes = Math.trunc(Number(process.env.INVITE_MINUTES ?? 30));
if (!(minutes > 0)) throw new Error("INVITE_MINUTES는 1 이상이어야 해요");
const args = process.argv.slice(2).filter((a) => a !== "--token-only");
const at = args.findIndex((a) => a === "--role" || a.startsWith("--role="));
let role;
if (at >= 0) {
  const [flag] = args.splice(at, 1);
  role = flag.includes("=") ? flag.slice("--role=".length) : args.splice(at, 1)[0];
}
// 짐작해서 owner로 만들지 않는다: 가운데 -- 를 빠뜨리면 npm이 --role을 가져가 여기에는 오지 않는다 (--role=study면 흔적도 없다)
if (!["owner", "study"].includes(role)) throw new Error("권한을 적어 주세요: npm run cf:invite -- --role owner (newb 전체) 또는 -- --role study (공부만). 가운데 -- 도 있어야 해요");
if (args.some((a) => a === "study" || a === "owner")) throw new Error("npm run cf:invite -- --role study 처럼 가운데에 -- 를 넣어 주세요");
const remote = args.includes("--remote");
if (remote && !process.env.APP_ORIGIN?.startsWith("https://")) throw new Error("--remote는 APP_ORIGIN=https://… 과 함께 써야 해요 (링크가 그 주소로 만들어져요)");
const origin = new URL(process.env.APP_ORIGIN ?? "http://localhost:8787").origin;
const token = randomBytes(32).toString("base64url");
const hash = createHash("sha256").update(token).digest("hex");

execFileSync(
  "npx",
  [
    "wrangler", "d1", "execute", "newb", ...(remote ? [] : ["--local"]),
    "--command", `insert into auth_invites (token_hash, role, expires_at) values ('${hash}', '${role}', strftime('%Y-%m-%d %H:%M:%f', 'now', '+${minutes} minutes'))`,
    ...args,
  ],
  { stdio: ["ignore", "ignore", "inherit"] },
);

if (process.argv.includes("--token-only")) process.stdout.write(token);
else console.log(`\n권한: ${role === "study" ? "study (공부만)" : "owner (newb 전체)"}\n이 링크를 Passkey를 만들 기기에서 여세요 (${minutes}분 안에, 한 번만):\n\n  ${origin}${role === "study" ? "/study" : "/"}?invite=${token}\n`);
