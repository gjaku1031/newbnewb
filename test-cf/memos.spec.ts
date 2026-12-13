import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { addVirtualAuthenticator } from "../e2e/passkey";
import { fakeClaude, MEMO_ANSWER } from "./fake";
import { startServer, type Server } from "./server";

/**
 * 메모가 화면 → D1 → 실행기 → claude → D1 → 화면으로 도는지.
 * 실행기는 진짜 프로그램을 띄우고, claude는 가짜다. REAL_CLAUDE=1이면 이 서버의 진짜 claude로 돈다 (사용량을 조금 쓴다).
 */
const REAL = process.env.REAL_CLAUDE === "1";
const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
const TOKEN = randomBytes(32).toString("base64url");
const TEXT = "낼 10시 회의실A에서 팀장님이랑 주간회의. 법카 영수증은 쓴날 바로 올려야된대";

let server: Server;
const fake = fakeClaude();
let runner: ChildProcess | undefined;
let log = "";

function startRunner(env: Record<string, string> = {}) {
  runner = spawn("node", ["dist/runner.mjs"], { env: { ...process.env, ...(REAL ? {} : fake.env), NEWB_URL: server.origin, RUNNER_TOKEN: TOKEN, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  for (const s of [runner.stdout!, runner.stderr!]) s.on("data", (d) => (log += d));
}
async function stopRunner() {
  const r = runner;
  runner = undefined;
  if (!r || r.exitCode !== null) return;
  const gone = new Promise((done) => r.once("exit", done));
  r.kill("SIGTERM");
  await gone;
}

test.beforeAll(async () => {
  execFileSync("npm", ["run", "--silent", "runner:build"]);
  fake.answer({ ...MEMO_ANSWER, wiki: MEMO_ANSWER.wiki.slice(0, 1) });
  server = await startServer(8841, { seed: 1, args: ["--var", `RUNNER_TOKEN:${TOKEN}`] });
});
test.afterEach(stopRunner);
test.afterAll(() => {
  server?.stop();
  fake.remove();
});

async function open(page: Page) {
  await addVirtualAuthenticator(page);
  await page.goto(`${server.origin}/?invite=${server.invite()}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expect(page.getByRole("link", { name: "설정" }).first()).toBeVisible();
  await page.goto(`${server.origin}/memos`);
}
const card = (page: Page, text: string) => page.locator("article").filter({ hasText: text });
async function write(page: Page, text: string) {
  await page.getByPlaceholder("대충 적어두기").first().fill(text);
  await page.getByRole("button", { name: "메모", exact: true }).first().click();
  await expect(card(page, text)).toContainText(/정리 중|나중에 정리돼요/);
}

test("메모를 쓰면 저절로 정리되어 일정과 위키 변경까지 보인다", async ({ page }) => {
  test.setTimeout(240_000);
  startRunner();
  await open(page);
  await write(page, TEXT);
  const memo = card(page, TEXT);
  await expect(memo).not.toContainText("정리 중", { timeout: REAL ? 200_000 : 30_000 });
  await expect(memo, log).not.toContainText("정리하지 못했어요");
  await expect(memo).toContainText(/일정 추가 · .*10:00/);
  await page.screenshot({ path: `${SHOTS}/메모-정리${REAL ? "-진짜-claude" : ""}.png` });
  if (REAL) console.log(await memo.innerText(), `\n${log}`);
  else {
    await expect(memo).toContainText("위키 갱신");
    await expect(memo).toContainText("확인 필요");
    await page.goto(`${server.origin}/wiki/corporate-card`);
    // 검토를 안 한 변경을 '모순 0건'이라고 하지 않는다
    await expect(page.getByRole("region", { name: "변경 확인" })).toContainText("모순 검토를 안 해서 아직 반영하지 않았어요");
    await page.goto(`${server.origin}/wiki`);
    await expect(page.getByRole("listitem").filter({ hasText: "메모 내용 반영" })).toContainText("검토 안 함");
    await expect(page.locator("body")).not.toContainText("모순 0건");
  }
  await page.goto(`${server.origin}/memos`);
  await expect(card(page, TEXT)).toContainText("일정 추가");
  // 작업 내용은 실행기 기록에 남지 않는다
  expect(log).not.toContain("회의");
});

test("실행기가 꺼져 있거나 로그인이 없으면 실패로 닫지 않고 기다렸다가, 돌아오면 정리된다", async ({ page }) => {
  test.skip(REAL, "가짜 claude로만");
  await open(page);
  const text = "로그인이 없을 때 쓴 메모";
  await write(page, text);
  fake.mode("login");
  startRunner();
  const state = async () => (await (await page.request.get(`${server.origin}/api/workspace`)).json()).runner.state;
  await expect.poll(state).toBe("login");
  await page.waitForTimeout(7_000);
  // 지금은 안 되는 까닭을 알리고, 도는 중인 것처럼 보이지 않는다
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "로그인이 풀렸어요" })).toBeVisible();
  await expect(card(page, text)).toContainText("나중에 정리돼요");
  await expect(page.locator("body")).not.toContainText("API 키");
  await page.screenshot({ path: `${SHOTS}/메모-로그인-풀림.png` });
  expect(server.sql("select status || ':' || attempts as v from jobs where status <> 'done'")).toContain("queued:0");
  await stopRunner();
  fake.mode("ok");
  startRunner();
  await expect(card(page, text)).toContainText("일정 추가", { timeout: 60_000 });
});

test("정리하다 실행기가 멈추면 작업을 되돌려 놓고, 다시 켜면 이어서 한다", async ({ page }) => {
  test.skip(REAL, "가짜 claude로만");
  await open(page);
  fake.mode("hang");
  startRunner();
  const text = "정리하는 중에 멈춘 메모";
  await write(page, text);
  const job = () => server.sql("select status || ':' || attempts as v from jobs where status <> 'done'");
  await expect.poll(job, { timeout: 20_000 }).toContain("running:1");
  await stopRunner();
  expect(job()).toContain("queued:0");
  fake.mode("ok");
  startRunner();
  await expect(card(page, text)).toContainText("일정 추가", { timeout: 60_000 });
});
