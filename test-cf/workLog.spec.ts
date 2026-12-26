import { randomBytes } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test as base, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import type { WorkLogDay } from "@/lib/workLog";
import { addVirtualAuthenticator } from "./passkey";
import { fakeClaude } from "./fake";
import { fakeBeeper } from "./fake/beeper";
import { startServer, type Server } from "./server";

/** 업무일지: 시간표를 끌어 적기 → 순서 → 미리보기 → 나와의 채팅. 카톡(Beeper)과 claude는 가짜, 실행기는 진짜 */

const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
const PHONE = { width: 390, height: 844 };
const TOKEN = randomBytes(32).toString("base64url");
const [ME, BOSS] = ["!me:beeper.local", "!boss:beeper.local"];
let server: Server;
let beeper: Awaited<ReturnType<typeof fakeBeeper>>;
let runner: ChildProcess;
const fake = fakeClaude();

const test = base.extend<{ app: Page; expected: RegExp | null }>({
  /** 일부러 낸 오류 */
  expected: [null, { option: true }],
  app: async ({ page, expected }, run) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !(m.location().url.endsWith("/api/auth/me") && m.text().includes("401")) && errors.push(`${m.text()} ${m.location().url}`));
    await addVirtualAuthenticator(page);
    await page.goto(`${server.origin}/?invite=${server.invite()}`);
    await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
    await expect(page.getByRole("link", { name: "설정" }).first()).toBeVisible();
    await run(page);
    expect(errors.filter((e) => !expected?.test(e))).toEqual([]);
  },
});
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  beeper = await fakeBeeper();
  beeper.chats.push({ id: BOSS, title: "팀장님", type: "single", total: 2 }, { id: ME, title: "@me:beeper.com", type: "single", total: 1 });
  server = await startServer(8895, { seed: 1, args: ["--var", `RUNNER_TOKEN:${TOKEN}`, ...beeper.vars] });
  runner = spawn("node", ["dist/runner.mjs"], { env: { ...process.env, ...fake.env, NEWB_URL: server.origin, RUNNER_TOKEN: TOKEN }, stdio: "ignore" });
});
test.afterAll(() => {
  runner?.kill("SIGTERM");
  server?.stop();
  beeper?.stop();
  fake.remove();
});

const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });
const dialog = (page: Page) => page.getByRole("dialog", { name: "업무일지 작성" });
const today = (page: Page) => page.evaluate(() => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }));
const saved = async (page: Page, day: string) => (await (await page.request.get(`${server.origin}/api/worklogs/${day}`)).json()) as WorkLogDay;
/** 이 시각의 칸 가운데. 화면 밖이면 굴린다 */
async function spot(page: Page, minute: number) {
  await page.evaluate((top) => document.querySelector("[data-log-scroll]")!.scrollTo({ top }), ((minute - 420) / 10) * 20 - 120);
  const box = (await page.getByTestId("timetable").boundingBox())!;
  return { x: box.x + 160, y: box.y + ((minute - 420) / 10) * 20 + 10 };
}
async function drag(page: Page, from: number, to: number) {
  const a = await spot(page, from);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x, a.y + ((to - from) / 10) * 20, { steps: 6 });
  await page.mouse.up();
}
async function openLog(page: Page) {
  await page.goto(`${server.origin}/tasks`);
  await page.getByRole("button", { name: "업무일지 작성" }).click();
  await expect(dialog(page).getByText("저장됨")).toBeVisible();
}

test("끌어서 적고, 옮기고, 늘리고, 겹치면 막는다. 새로고침해도 남는다", async ({ app: page }) => {
  await page.goto(`${server.origin}/tasks`);
  // '보고' 바로 왼쪽
  const [log, report] = [(await page.getByRole("button", { name: "업무일지 작성" }).boundingBox())!, (await page.getByRole("button", { name: "보고", exact: true }).boundingBox())!];
  expect(log.y).toBe(report.y);
  expect(report.x - log.x - log.width).toBeLessThan(16);
  await openLog(page);
  const win = dialog(page);
  await expect(win.getByText("아직 적은 업무가 없어요.")).toBeVisible();
  await drag(page, 540, 590);
  await expect(win.getByLabel("시작 시각")).toHaveValue("540");
  await expect(win.getByLabel("끝 시각")).toHaveValue("600");
  await win.getByRole("button", { name: "저장" }).click();
  await expect(win.getByRole("alert")).toContainText("무엇을 했는지");
  await win.getByLabel("한 일").fill("강사 모집 공고문 작성");
  await win.getByRole("button", { name: "완료", exact: true }).click();
  await shot(page, "w1-적기");
  await win.getByLabel("한 일").press("Enter");
  await drag(page, 600, 620);
  await win.getByLabel("한 일").pressSequentially("경로식당 배식 지원");
  await win.getByRole("button", { name: "진행중", exact: true }).click();
  await win.getByRole("button", { name: "저장" }).click();
  await drag(page, 840, 860);
  await win.getByLabel("한 일").fill("주간 회의 참석");
  await win.getByRole("button", { name: "예정", exact: true }).click();
  // 시각을 바꿔 겹치게 하면 저장되지 않는다
  await win.getByLabel("시작 시각").selectOption("610");
  await win.getByRole("button", { name: "저장" }).click();
  await expect(win.getByRole("alert")).toContainText("10:00~10:30 업무와 시간이 겹쳐요");
  await win.getByLabel("시작 시각").selectOption("840");
  await win.getByLabel("끝 시각").selectOption("870");
  await win.getByLabel("한 일").press("Enter");
  await expect(win.getByText("적은 업무 3")).toBeVisible();

  // 옮기기와 길이 바꾸기
  await drag(page, 850, 910);
  await expect(page.getByText("15:00~15:30로 바꿨어요")).toBeVisible();
  const end = await spot(page, 920);
  await page.mouse.move(end.x, end.y + 7);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y + 47, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByText("15:00~15:50로 바꿨어요")).toBeVisible();
  await expect(win.getByText("저장됨")).toBeVisible();
  const day = await today(page);
  expect((await saved(page, day)).entries.map((e) => [e.start, e.end, e.text, e.state])).toEqual([
    [540, 600, "강사 모집 공고문 작성", "done"],
    [600, 630, "경로식당 배식 지원", "doing"],
    [900, 950, "주간 회의 참석", "plan"],
  ]);
  await shot(page, "w2-시간표");

  // 적던 채로 바깥을 눌러도 남는다
  await drag(page, 1000, 1020);
  await win.getByLabel("한 일").fill("지울 일");
  await page.mouse.click(5, 5);
  await expect(win).toHaveCount(0);
  await openLog(page);
  await win.getByRole("button", { name: /지울 일/ }).last().click();
  // Esc는 적던 칸만 닫는다
  await page.keyboard.press("Escape");
  await expect(win.getByText("적은 업무 4")).toBeVisible();
  await win.getByRole("button", { name: /지울 일/ }).last().click();
  await win.getByRole("button", { name: "지우기" }).click();
  await expect(win.getByText("적은 업무 3")).toBeVisible();
});

test("순서를 정하고, 고친 미리보기 그대로 나와의 채팅에만 나간다", async ({ app: page }) => {
  await openLog(page);
  const win = dialog(page);
  await win.getByRole("button", { name: "다음", exact: true }).click();
  const rows = win.getByRole("listitem");
  const grip = (await win.getByRole("button", { name: "주간 회의 참석 순서 바꾸기" }).boundingBox())!;
  const first = (await rows.first().boundingBox())!;
  await page.mouse.move(grip.x + 20, grip.y + 20);
  await page.mouse.down();
  await page.mouse.move(grip.x + 20, first.y + 8, { steps: 12 });
  await shot(page, "w3-순서");
  await page.mouse.up();
  await expect(rows.first()).toContainText("주간 회의 참석");
  // 자판으로도
  await win.getByRole("button", { name: "경로식당 배식 지원 순서 바꾸기" }).focus();
  await page.keyboard.press("Space");
  await page.waitForTimeout(300);
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(300);
  await page.keyboard.press("Space");
  await expect(rows.nth(1)).toContainText("경로식당 배식 지원");

  fake.answer({
    groups: [{ title: "교육문화 관련", items: [{ text: "강사 모집 공고문 작성", sub: ["공고문 보고"] }] }, { title: "기타 업무", items: [{ text: "주간 회의 참석 예정", sub: [] }, { text: "경로식당 배식 지원 중", sub: [] }] }],
    today: ["주간 회의 참석", "경로식당 배식 지원", "강사 모집 공고문 작성"],
    rows: [{ n: 1, text: "주간 회의" }, { n: 2, text: "배식 지원" }, { n: 3, text: "공고문 작성" }],
    review: ["강사 모집을 차질 없이 준비함."],
    next: [1, 77],
  });
  await page.waitForTimeout(500);
  await win.getByRole("button", { name: "다음", exact: true }).click();
  await expect(win.getByText("양식에 맞춰 나누는 중이에요")).toBeVisible();
  await expect(win.getByText("Claude가 양식에 맞춰 나눴어요")).toBeVisible({ timeout: 40_000 });
  await expect(win.getByLabel("과 업무일지 글")).toHaveValue("1. [교육문화 관련]\n- 강사 모집 공고문 작성\n     → 공고문 보고\n2. [기타 업무]\n- 주간 회의 참석 예정\n- 경로식당 배식 지원 중");
  await expect(win.getByLabel("15:00~15:50 내용")).toHaveValue("주간 회의 (예정)");
  const next = await win.getByLabel("차일업무").inputValue();
  expect(next).toMatch(/^- .+$/);
  const waiting = await page.evaluate(async () => (await (await fetch("/api/workspace")).json()).items.filter((i: { kind: string; status?: string }) => i.kind === "task" && i.status === "todo").map((i: { title: string }) => i.title));
  expect(waiting).toContain(next.slice(2));

  await win.getByLabel("평가", { exact: true }).fill("- 직접 고친 평가임.");
  await page.waitForTimeout(500);
  await win.getByRole("button", { name: "나에게 카톡 보내기" }).click();
  await expect(win.getByText("업무일지의 담당자를 적어 주세요.")).toBeVisible();
  expect(beeper.sent).toEqual([]);
  await win.getByLabel("담당자").fill("홍길동 사회복지사");
  await shot(page, "w4-미리보기");

  // 돌아갔다 와도 고친 글이 남고 Claude를 다시 부르지 않는다
  const calls = fake.calls().length;
  await win.getByRole("button", { name: "이전" }).click();
  await page.waitForTimeout(500);
  await win.getByRole("button", { name: "다음", exact: true }).click();
  await expect(win.getByLabel("평가", { exact: true })).toHaveValue("- 직접 고친 평가임.");
  expect(fake.calls().length).toBe(calls);

  const [down] = await Promise.all([page.waitForEvent("download"), (async () => {
    beeper.reply.upload = 500;
    await page.waitForTimeout(500);
    await win.getByRole("button", { name: "나에게 카톡 보내기" }).click();
    await expect(win.getByRole("heading", { name: "다 보내지 못했어요" })).toBeVisible();
    await expect(win.getByText("못 보냄")).toHaveCount(1);
    await win.getByRole("button", { name: "hwpx 파일 내려받기" }).click();
  })()]);
  delete beeper.reply.upload;
  await win.getByRole("button", { name: "못 보낸 것만 다시 보내기" }).click();
  await expect(win.getByRole("heading", { name: "보냈어요" })).toBeVisible();
  await shot(page, "w5-보냄");
  expect(beeper.sent.map((m) => m.room)).toEqual([ME, ME]);
  expect(beeper.sent[0].text).toContain("1. [교육문화 관련]");
  const name = `${(await today(page)).slice(2).replaceAll("-", "")} 일일업무일지.hwpx`;
  expect(beeper.sent[1].file!.name).toBe(name);
  const section = strFromU8(unzipSync(Buffer.from(beeper.sent[1].file!.content, "base64"))["Contents/section0.xml"]);
  for (const text of ["홍길동 사회복지사", "직접 고친 평가임.", "주간 회의 (예정)", next.slice(2)]) expect(section).toContain(text);
  expect(down.suggestedFilename().normalize("NFC")).toBe(name);
  expect(readFileSync(await down.path()).subarray(0, 2).toString()).toBe("PK");

  await win.getByRole("button", { name: "닫기" }).click();
  await openLog(page);
  expect((await saved(page, await today(page))).writer).toBe("홍길동 사회복지사");
});

test.describe("연결이 끊겼을 때", () => {
test.use({ expected: /saveLogEntry|\[worklog\] 저장 실패/ });
test("저장하지 못하면 알리고, 다시 누르면 이어서 저장한다", async ({ app: page }) => {
  await openLog(page);
  const win = dialog(page);
  await win.getByRole("button", { name: "다음 날" }).click();
  await expect(win.getByText("아직 적은 업무가 없어요.")).toBeVisible();
  await page.route("**/api/rpc/saveLogEntry", (r) => r.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
  await drag(page, 540, 560);
  await win.getByLabel("한 일").fill("끊긴 동안 적은 일");
  await win.getByLabel("한 일").press("Enter");
  await expect(win.getByText("저장하지 못했어요")).toBeVisible();
  await page.unroute("**/api/rpc/saveLogEntry");
  await win.getByRole("button", { name: "다시", exact: true }).click();
  await expect(win.getByText("저장됨")).toBeVisible();
  const next = new Date(`${await today(page)}T12:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  expect((await saved(page, next.toISOString().slice(0, 10))).entries.map((e) => [e.text, e.state])).toEqual([["끊긴 동안 적은 일", "plan"]]);
});
});

test.describe("폰", () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });
  test("길게 눌러 적고, 규칙으로 나누고, 옆으로 넘치지 않는다", async ({ app: page }) => {
    await openLog(page);
    const win = dialog(page);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const a = await spot(page, 720);
    await touch("touchStart", a.x, a.y);
    await page.waitForTimeout(400);
    for (let i = 1; i <= 5; i++) await touch("touchMove", a.x, a.y + i * 12);
    await touch("touchEnd");
    await expect(win.getByLabel("끝 시각")).toHaveValue("760");
    await win.getByLabel("한 일").fill("환불 서류 정리");
    await page.waitForTimeout(300);
    await shot(page, "w6-폰-적기");
    await win.getByRole("button", { name: "저장" }).click();
    await expect(win.getByText("저장됨")).toBeVisible();
    // 짧게 밀면 적히지 않고 굴러간다
    const b = await spot(page, 1080);
    await touch("touchStart", b.x, b.y);
    for (let i = 1; i <= 5; i++) await touch("touchMove", b.x, b.y - i * 15);
    await touch("touchEnd");
    await expect(win.getByLabel("한 일")).toHaveCount(0);
    await win.getByRole("button", { name: "다음", exact: true }).click();
    await shot(page, "w7-폰-순서");
    await page.waitForTimeout(500);
    await win.getByRole("button", { name: "다음", exact: true }).click();
    await win.getByRole("button", { name: "기다리지 않고 기본 규칙으로 나누기" }).click();
    await expect(win.getByLabel("과 업무일지 글")).toHaveValue(/환불 서류 정리/);
    await shot(page, "w8-폰-과업무일지");
    await win.getByRole("button", { name: "업무일지", exact: true }).click();
    await expect(win.getByLabel("12:00~12:40 내용")).toHaveValue(/환불 서류 정리/);
    await shot(page, "w9-폰-업무일지");
    expect(await win.evaluate((d) => [d, ...d.querySelectorAll("*")].filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflowX !== "visible" && getComputedStyle(x).textOverflow !== "ellipsis").map((x) => x.className))).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
  });
});
