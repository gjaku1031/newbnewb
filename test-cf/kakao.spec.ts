import { randomBytes } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { expect, test as base, type Page } from "@playwright/test";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import { addVirtualAuthenticator } from "./passkey";
import { fakeClaude } from "./fake";
import { fakeBeeper } from "./fake/beeper";
import { startServer, type Server } from "./server";

/** 카톡: 방 등록 → 보고 → 매일 읽기 → 알림 → 노트. 카톡(Beeper)과 claude는 가짜, 실행기는 진짜 */

const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
const PHONE = { width: 393, height: 759 };
const TOKEN = randomBytes(32).toString("base64url");
const [TEAM, BOSS] = ["!team:beeper.local", "!boss:beeper.local"];
let server: Server;
let beeper: Awaited<ReturnType<typeof fakeBeeper>>;
let runner: ChildProcess;
const fake = fakeClaude();

const test = base.extend<{ app: Page }>({
  app: async ({ page }, run) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !(m.location().url.endsWith("/api/auth/me") && m.text().includes("401")) && errors.push(`${m.text()} ${m.location().url}`));
    await addVirtualAuthenticator(page);
    await page.goto(`${server.origin}/?invite=${server.invite()}`);
    await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
    await expect(page.getByRole("link", { name: "설정" }).first()).toBeVisible();
    await run(page);
    expect(errors).toEqual([]);
  },
});
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  beeper = await fakeBeeper();
  beeper.chats.push({ id: TEAM, title: "업무방", type: "group", total: 8 }, { id: BOSS, title: "팀장님", type: "single", total: 2 }, { id: "!etc:beeper.local", title: "행사방", type: "group", total: 5 });
  for (let n = 1; n <= 16; n++) beeper.chats.push({ id: `!more${n}:beeper.local`, title: `모임 ${n}`, type: "group", total: 3 });
  server = await startServer(8855, { seed: 1, args: ["--var", `RUNNER_TOKEN:${TOKEN}`, ...beeper.vars] });
  runner = spawn("node", ["dist/runner.mjs"], { env: { ...process.env, ...fake.env, NEWB_URL: server.origin, RUNNER_TOKEN: TOKEN }, stdio: "ignore" });
});
test.afterAll(() => {
  runner?.kill("SIGTERM");
  server?.stop();
  beeper?.stop();
  fake.remove();
});
const workspace = async (page: Page) => (await (await page.request.get(`${server.origin}/api/workspace`)).json()) as WorkspaceSnapshot;
async function saves(page: Page, name: string, act: () => Promise<unknown>) {
  const done = page.waitForResponse((r) => r.url().endsWith(`/api/rpc/${name}`));
  await act();
  expect((await done).status()).toBe(200);
}
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);

test("설정에서 방을 가져와 등록하고, 매일 읽을 방을 고른다", async ({ app: page }) => {
  await page.goto(`${server.origin}/settings`);
  await expect(page.getByText("아직 등록한 방이 없어요")).toBeVisible();
  const manage = page.getByRole("button", { name: "채팅방 관리" });
  const win = page.getByRole("dialog", { name: "채팅방 관리" });
  await expect(page.getByLabel("채팅방 찾기")).toHaveCount(0);
  await manage.click();
  await win.getByRole("button", { name: "동기화", exact: true }).click();
  // 여덟 개씩 나눠 보이고, 찾으면 첫 쪽부터 보인다
  const rows = win.getByRole("button", { name: / 등록$/ });
  await expect(rows).toHaveCount(8);
  await expect(win.getByRole("button", { name: "이전 쪽" })).toBeDisabled();
  await win.getByRole("button", { name: "다음 쪽" }).click();
  await win.getByRole("button", { name: "다음 쪽" }).click();
  await expect(win.getByText("3 / 3")).toBeVisible();
  await expect(rows).toHaveCount(3);
  await expect(win.getByRole("button", { name: "다음 쪽" })).toBeDisabled();
  const search = win.getByLabel("채팅방 찾기");
  await search.fill("행사방");
  await expect(rows).toHaveCount(1);
  await expect(win.getByRole("navigation")).toHaveCount(0);
  for (const name of ["업무방", "팀장님"]) {
    await search.fill(name);
    await saves(page, "setRoom", () => rows.click());
    await expect(win.getByText("등록함")).toBeVisible();
  }
  await win.getByRole("button", { name: "닫기" }).click();
  await expect(win).toHaveCount(0);
  await saves(page, "setRoom", () => page.getByRole("checkbox", { name: "매일 읽기" }).first().click());
  await shot(page, "k1-채팅방");

  // 등록한 방이 맨 앞에 오고, 뺀 줄은 그 자리에 있다. 다시 등록하면 '매일 읽기'도 돌아온다
  await manage.click();
  const off = win.getByRole("button", { name: / 빼기$/ });
  await expect(off).toHaveCount(2);
  await page.screenshot({ path: `${SHOTS}/k1-채팅방-관리.png` });
  const name = (await off.first().getAttribute("aria-label"))!.replace(/ 빼기$/, "");
  await saves(page, "setRoom", () => off.first().click());
  expect((await workspace(page)).rooms.find((r) => r.name === name)?.registered).toBeFalsy();
  await expect(rows.first()).toHaveAccessibleName(`${name} 등록`);
  await saves(page, "setRoom", () => rows.first().click());
  expect((await workspace(page)).rooms.find((r) => r.name === name)).toMatchObject({ registered: true, readDaily: true });
  await page.goBack();
  await expect(win).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "설정" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "매일 읽기" })).toHaveCount(2);
  expect((await workspace(page)).rooms.filter((r) => r.registered).map((r) => r.name).sort()).toEqual(["업무방", "팀장님"]);
});

test("보고: 다듬고, 방을 고르고, 확인하고 보낸다. 다시 보내기는 처음부터, 방은 비어 있다", async ({ app: page }) => {
  await page.goto(`${server.origin}/tasks`);
  await page.getByRole("button", { name: "보고", exact: true }).click();
  const win = page.getByRole("dialog", { name: "보고" });
  await win.getByLabel("보낼 말").fill("주간 보고서 다 썼음");
  fake.answer({ text: "주간 보고서 작성을 마쳤습니다.", slug: null, form: null });
  await win.getByRole("button", { name: "위키 양식으로 다듬기" }).click();
  await expect(win.getByLabel("보낼 말")).toHaveValue("주간 보고서 작성을 마쳤습니다.", { timeout: 30_000 });
  await win.getByRole("button", { name: "원래대로" }).click();
  await expect(win.getByLabel("보낼 말")).toHaveValue("주간 보고서 다 썼음");
  await shot(page, "k2-보고-쓰기");
  await win.getByRole("button", { name: "다음" }).click();
  await expect(win.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await expect(win.getByRole("button", { name: "다음" })).toBeDisabled();
  await expect(win.getByText("행사방")).toHaveCount(0);
  await win.getByRole("checkbox", { name: /업무방/ }).check();
  await win.getByRole("checkbox", { name: /팀장님/ }).check();
  await page.waitForTimeout(600);
  // 빠르게 두 번 눌러도 확인 단계에서 멈춘다
  await win.getByRole("button", { name: "다음" }).dblclick();
  await expect(win.getByRole("heading", { name: "이대로 보낼까요?" })).toBeVisible();
  await page.waitForTimeout(600);
  expect(beeper.sent).toEqual([]);
  await shot(page, "k3-보고-확인");
  beeper.reply[BOSS] = 500;
  await saves(page, "sendReport", () => win.getByRole("button", { name: "2곳에 보내기" }).click());
  await expect(win.getByRole("status")).toContainText("1곳에 보냈어요");
  expect(beeper.sent).toEqual([{ room: TEAM, text: "주간 보고서 다 썼음" }]);
  await shot(page, "k4-보고-이력");

  const report = win.getByRole("article").first();
  const again = win.getByRole("button", { name: /못 보낸 1곳에 보내기/ });
  if (await again.isVisible()) {
    delete beeper.reply[BOSS];
    await saves(page, "retryReport", () => again.click());
    await expect(again).toHaveCount(0);
    expect(beeper.sent).toHaveLength(2);
  }
  await report.getByRole("button", { name: "다시 보내기" }).click();
  await expect(win.getByRole("heading", { name: "보고", exact: true })).toBeVisible();
  await expect(win.getByLabel("보낼 말")).toHaveValue("주간 보고서 다 썼음");
  await win.getByRole("button", { name: "다음" }).click();
  await expect(win.getByRole("checkbox", { checked: true })).toHaveCount(0);
});

test("알림: 지금 읽기 → 수락하면 업무가 되고, 거절은 되돌릴 수 있고, 주의는 노트로", async ({ app: page }) => {
  const { id: daily, name: room } = (await workspace(page)).rooms.find((r) => r.readDaily)!;
  beeper.messages[daily] = [
    { id: "1", senderName: "팀장", timestamp: new Date().toISOString(), text: "금요일까지 인쇄물 준비해 주세요" },
    { id: "2", senderName: "팀장", timestamp: new Date().toISOString(), text: "개인 메일로 보내지 않게 주의하세요" },
    { id: "3", senderName: "팀장", timestamp: new Date().toISOString(), text: "명찰도 챙겨 주세요" },
  ];
  const task = { by: "팀장님", start: null, end: null };
  fake.answer({ notes: [{ m: 2, by: "팀장님", text: "개인 메일로 보내지 않기" }], tasks: [{ m: 1, ...task, by: "과장님", title: "인쇄물 준비", priority: "high" }, { m: 3, ...task, title: "명찰 챙기기", priority: "mid" }], events: [], moves: [], wiki: [] });
  await page.goto(`${server.origin}/alerts`);
  await page.getByRole("button", { name: "지금 읽기" }).click();
  await expect(page.getByText("인쇄물 준비", { exact: true })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: /알림/ })).toContainText("2");
  // 고를 것과 노트에 올린 것 모두 어느 방의 글인지 보인다
  await expect(page.getByRole("listitem").filter({ hasText: "인쇄물 준비" })).toContainText(`${room} · 과장님 · `);
  await expect(page.getByRole("listitem").filter({ hasText: "개인 메일로 보내지 않기" })).toContainText(room);
  await shot(page, "k5-알림");
  await saves(page, "acceptAlert", () => page.getByRole("listitem").filter({ hasText: "인쇄물 준비" }).getByRole("button", { name: "수락" }).click());
  await saves(page, "rejectAlert", () => page.getByRole("listitem").filter({ hasText: "명찰 챙기기" }).getByRole("button", { name: "거절" }).click());
  await page.getByRole("button", { name: "되돌리기", exact: true }).click();
  await page.getByRole("listitem").filter({ hasText: "명찰 챙기기" }).getByRole("button", { name: "고쳐서 넣기" }).click();
  const win = page.getByRole("dialog", { name: "새 업무" });
  await win.getByLabel("업무 내용").fill("명찰 5개 챙기기");
  await saves(page, "acceptAlert", () => win.getByRole("button", { name: "만들기", exact: true }).click());
  await expect(page.getByRole("listitem").filter({ hasText: "인쇄물 준비" })).toContainText(`업무에 넣기 · ${room} · 과장님`);
  const { items, notes } = await workspace(page);
  expect(items.find((i) => i.title === "인쇄물 준비")).toMatchObject({ kind: "task", priority: "high", status: "todo" });
  expect(items.some((i) => i.title === "명찰 5개 챙기기")).toBe(true);
  expect(notes).toMatchObject([{ text: "개인 메일로 보내지 않기", claude: true }]);
});

test("노트: 추가하고, 순서를 바꾸고, 지우고 되돌린다", async ({ app: page }) => {
  await page.goto(`${server.origin}/tasks`);
  const notes = page.getByRole("list", { name: "노트" });
  await notes.getByRole("button", { name: "노트 추가" }).click();
  await notes.getByLabel("새 노트").fill("회의록은 당일 공유");
  await saves(page, "addNote", () => page.keyboard.press("Enter"));
  const first = async () => (await workspace(page)).notes[0].text;
  const top = await first();
  const rows = notes.locator("[data-note]");
  await expect(rows).toHaveCount(2);
  const [a, b] = [(await rows.nth(0).getByRole("button", { name: /순서 바꾸기/ }).boundingBox())!, (await rows.nth(1).boundingBox())!];
  await saves(page, "orderNotes", async () => {
    await page.mouse.move(a.x + 10, a.y + 10);
    await page.mouse.down();
    await page.mouse.move(a.x + 10, b.y + b.height - 4, { steps: 8 });
    await page.mouse.up();
  });
  expect(await first()).not.toBe(top);
  await rows.nth(1).getByRole("button", { name: /순서 바꾸기/ }).focus();
  await saves(page, "orderNotes", () => page.keyboard.press("ArrowUp"));
  expect(await first()).toBe(top);
  await notes.getByRole("button", { name: /개인 메일/, expanded: false }).click();
  await expect(notes.getByText("개인 메일로 보내지 않게 주의하세요")).toBeVisible();
  await shot(page, "k6-노트");
  await saves(page, "deleteNote", () => notes.getByRole("button", { name: "회의록은 당일 공유 지우기" }).click());
  await expect(rows).toHaveCount(1);
  await page.getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(rows).toHaveCount(2);
});

test.describe("폰", () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });
  test("새 화면들이 옆으로 넘치지 않는다", async ({ app: page }) => {
    for (const [path, name] of [["/tasks", "업무"], ["/alerts", "알림"], ["/settings", "설정"]] as const) {
      await page.goto(server.origin + path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await noSideways(page);
      await shot(page, `k9-폰-${name}`);
    }
    await page.goto(`${server.origin}/tasks`);
    await page.getByRole("button", { name: "보고", exact: true }).tap();
    const win = page.getByRole("dialog", { name: "보고" });
    await expect(win).toBeVisible();
    expect(await win.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await page.screenshot({ path: `${SHOTS}/k9-폰-보고.png` });

    await page.goto(`${server.origin}/settings`);
    await page.getByRole("button", { name: "채팅방 관리" }).tap();
    const rooms = page.getByRole("dialog", { name: "채팅방 관리" });
    await expect(rooms.getByRole("button", { name: "다음 쪽" })).toBeInViewport();
    expect(await rooms.evaluate((el) => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight])).toEqual([0, 0]);
    await page.screenshot({ path: `${SHOTS}/k9-폰-채팅방-관리.png` });
  });
});
