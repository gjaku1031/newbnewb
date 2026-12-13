import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import type { Role } from "@/lib/role";
import { addVirtualAuthenticator } from "../e2e/passkey";
import { fakeAnthropic } from "./fake/anthropic";
import { startServer, type Server } from "./server";

/** 말풍선 챗봇 화면 — 가짜 Claude 서버로 */

const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
const { defaultBrowserType: _a, ...phone } = devices["iPhone 15"];
const { defaultBrowserType: _b, ...pad } = devices["iPad Pro 11 landscape"];
void [_a, _b];
const ANSWER = "점심 메뉴라면 **김치찌개**가 무난해요.\n\n- 빨리 나와요\n- 대개 만 원 안쪽이에요\n\n1. 식당을 고르고\n2. 12시 전에 가세요\n\n```\n<img src=x onerror=\"window.hacked=1\">\n```\n<b>굵게 아님</b>";

let server: Server;
let claude: Awaited<ReturnType<typeof fakeAnthropic>>;
test.beforeAll(async () => {
  claude = await fakeAnthropic();
  server = await startServer(8871, { seed: 1, args: claude.vars() });
  const questions = [1, 2, 3].map((no) => ({
    id: `24-01-0${no}`, subject: 1, chapter: 1, freq: 4, rate: 70, stem: `${no}번 과일 문제로 옳은 것은?`, box: null, choices: [`오답 가${no}`, `오답 나${no}`, `정답 다${no}`, `오답 라${no}`, `오답 마${no}`], answer: 2,
    explanation: "풀이의 첫 줄\n① 첫째\n② 둘째\n④ 넷째\n⑤ 다섯째", detail: null, notices: [],
  }));
  const input = join(server.state, "app.json");
  writeFileSync(input, JSON.stringify({ subjects: [{ id: 1, period: 1, title: "과일학" }], chapters: [{ subject: 1, no: 1, title: "사과" }], questions, notes: {} }));
  execFileSync("node", ["tools/study/build-sql.mjs", input, server.state]);
  execFileSync("npx", ["wrangler", "d1", "execute", "newb", "--local", "--persist-to", server.state, "--file", join(server.state, "study.sql")], { env: { ...process.env, CI: "1" } });
});
test.afterAll(() => {
  server?.stop();
  claude?.stop();
});
test.beforeEach(() => {
  claude.set({ answer: ANSWER });
  claude.calls.length = 0;
  server.sql("delete from scheduled_runs; delete from study_states; delete from study_attempts; delete from study_sessions");
});

async function signIn(page: Page, role: Role, path = "/") {
  await addVirtualAuthenticator(page);
  await page.goto(`${server.origin}${path}?invite=${server.invite(role)}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expect(button(page)).toBeVisible();
}
const button = (page: Page) => page.getByRole("button", { name: "Claude에게 묻기" });
const panel = (page: Page) => page.getByRole("dialog", { name: "Claude에게 묻기" });
const field = (page: Page) => panel(page).getByRole("textbox", { name: "질문" });
const send = (page: Page) => panel(page).getByRole("button", { name: "보내기" });
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/챗봇-${name}.png` });
async function ask(page: Page, text: string) {
  await field(page).fill(text);
  await send(page).click();
}
/** 둘이 겹치지 않고, a가 화면 안에 있다 */
async function apart(page: Page, a: Locator, b: Locator) {
  const [x, y] = [(await a.boundingBox())!, (await b.boundingBox())!];
  expect(x.x + x.width <= y.x || y.x + y.width <= x.x || x.y + x.height <= y.y || y.y + y.height <= x.y, JSON.stringify([x, y])).toBe(true);
  const view = page.viewportSize()!;
  expect(x.x >= 0 && x.y >= 0 && x.x + x.width <= view.width && x.y + x.height <= view.height, JSON.stringify(x)).toBe(true);
}

test("PC: 묻고 답을 받고, HTML은 실행되지 않고, 닫았다 열거나 새로 고쳐도 남고, 새 대화로 비운다", async ({ page }) => {
  await signIn(page, "owner");
  await apart(page, button(page), page.getByRole("button", { name: "빠른 메모" }));
  await button(page).click();
  await expect(field(page)).toBeFocused();
  await shot(page, "PC-처음");
  await field(page).fill("점심 뭐 먹지?");
  await page.keyboard.press("Enter");
  await expect(panel(page).getByText("김치찌개")).toBeVisible();
  await expect(panel(page).getByText("<b>굵게 아님</b>")).toBeVisible();
  await expect(panel(page).locator("img, b")).toHaveCount(0);
  expect(await page.evaluate(() => (window as { hacked?: number }).hacked)).toBeUndefined();
  await shot(page, "PC-밝은");
  await page.emulateMedia({ colorScheme: "dark" });
  await shot(page, "PC-어두운");
  await page.emulateMedia({ colorScheme: "light" });

  await ask(page, "또 하나만");
  await expect(panel(page).getByText("김치찌개")).toHaveCount(2);
  expect(claude.calls[1].body.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);

  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  await page.reload();
  await button(page).click();
  await expect(panel(page).getByText("점심 뭐 먹지?")).toBeVisible();
  await panel(page).getByRole("button", { name: "새 대화" }).click();
  await expect(panel(page).getByText("점심 뭐 먹지?")).toHaveCount(0);
  await page.reload();
  await button(page).click();
  await expect(panel(page).getByText("무엇이든 물어보세요")).toBeVisible();
});

test("PC: 쓰던 빠른 메모를 가리거나 닫지 않는다", async ({ page }) => {
  await signIn(page, "owner");
  await page.getByRole("button", { name: "빠른 메모" }).click();
  const memo = page.getByRole("dialog", { name: "빠른 메모" });
  await memo.getByRole("textbox").fill("쓰던 메모");
  await button(page).click();
  await apart(page, panel(page), memo);
  await shot(page, "PC-빠른메모와-함께");
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(memo.getByRole("textbox")).toHaveValue("쓰던 메모");
});

test("멈추기, 다른 화면으로 가도 이어지는 답, 오류와 다시 묻기", async ({ page }) => {
  await signIn(page, "owner");
  await button(page).click();
  claude.set({ answer: "가나다라".repeat(500), every: 30 });
  await ask(page, "길게 써 줘");
  await expect(panel(page).getByText(/가나다라가나다라/)).toBeVisible();
  await page.getByRole("group", { name: "일과 공부 전환" }).getByRole("link", { name: "공부" }).click();
  await expect(page).toHaveURL(/\/study$/);
  await expect(panel(page).getByRole("button", { name: "멈추기" })).toBeVisible();
  await panel(page).getByRole("button", { name: "멈추기" }).click();
  await expect(panel(page).getByText("여기서 멈췄어요.")).toBeVisible();
  await expect.poll(() => claude.calls[0].closedEarly).toBe(true);

  claude.set({ status: 402, type: "billing_error" });
  await ask(page, "하나 더");
  await expect(panel(page).getByRole("alert")).toContainText("크레딧을 다 썼어요");
  await shot(page, "PC-크레딧");
  claude.set({ answer: "이제 돼요." });
  await panel(page).getByRole("button", { name: "다시 묻기" }).click();
  await expect(panel(page).getByText("이제 돼요.")).toBeVisible();
  await expect(panel(page).getByRole("alert")).toHaveCount(0);

  claude.set({ answer: "", stop: "refusal" });
  await ask(page, "거절될 질문");
  await expect(panel(page).getByRole("alert")).toContainText("답하지 않았어요");
  claude.set({ breakAfter: "쓰다가" });
  await ask(page, "끊길 질문");
  await expect(panel(page).getByText("답을 받다가 연결이 끊겼어요.")).toBeVisible();
  await page.context().setOffline(true);
  await ask(page, "인터넷 없이");
  await expect(panel(page).getByRole("alert").last()).toContainText("인터넷에 연결되지 않았어요");
  await page.context().setOffline(false);
});

test("한글을 조합하는 중의 Enter는 보내지 않는다", async ({ page }) => {
  await signIn(page, "owner");
  await button(page).click();
  await field(page).fill("안녕");
  await field(page).dispatchEvent("keydown", { key: "Enter", isComposing: true, bubbles: true });
  await expect(field(page)).toHaveValue("안녕");
  expect(claude.calls).toHaveLength(0);
});

test.describe("폰", () => {
  test.use(phone);
  test("newb: 시트로 열리고, 메모 버튼·아래 탭과 겹치지 않고, 뒤로 가기로 닫힌다", async ({ page }) => {
    await signIn(page, "owner");
    await apart(page, button(page), page.getByRole("button", { name: "빠른 메모" }));
    await apart(page, button(page), page.getByRole("navigation", { name: "메뉴" }).last());
    await shot(page, "폰-버튼");
    await button(page).click();
    await expect(field(page)).toBeFocused();
    await ask(page, "점심 뭐 먹지?");
    await expect(panel(page).getByText("김치찌개")).toBeVisible();
    await shot(page, "폰-밝은");
    await page.emulateMedia({ colorScheme: "dark" });
    await shot(page, "폰-어두운");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // 자판이 올라온 높이만큼 시트도 올라온다
    await page.evaluate(() => document.documentElement.style.setProperty("--kb", "300px"));
    const sheet = (await panel(page).boundingBox())!;
    expect(Math.round(sheet.y + sheet.height)).toBeLessThanOrEqual(page.viewportSize()!.height - 300);
    expect(sheet.y).toBeGreaterThanOrEqual(0);
    await page.goBack();
    await expect(panel(page)).toHaveCount(0);
    await expect(button(page)).toBeVisible();
  });
});

for (const [name, device] of [["폰", phone], ["iPad", pad]] as const) {
  test.describe(`공부 ${name}`, () => {
    test.use(device);
    test("공부만 하는 사람도 쓰고, 문제를 푸는 동안 '정답 확인'·'다음 문제'와 겹치지 않는다", async ({ page }) => {
      await signIn(page, "study", "/study");
      await apart(page, button(page), page.getByRole("navigation", { name: "공부 메뉴" }));
      await shot(page, `공부-${name}-홈`);
      await page.goto(`${server.origin}/study#pick`);
      await page.getByRole("button", { name: /풀기|시작/ }).last().click();
      const check = page.getByRole("button", { name: "정답 확인" });
      await expect(check).toBeVisible();
      await expect(button(page)).toHaveCount(1);
      await apart(page, button(page), check);
      for (const choice of await page.locator("ol.opts > li").all()) await apart(page, button(page), choice);
      await shot(page, `공부-${name}-풀기`);
      await page.getByRole("button", { name: /정답 다/ }).click();
      await check.click();
      const next = page.getByRole("button", { name: /다음 문제|결과 보기/ });
      await apart(page, button(page), next);
      await shot(page, `공부-${name}-해설`);
      await button(page).click();
      await ask(page, "사과는 왜 빨개?");
      await expect(panel(page).getByText("김치찌개")).toBeVisible();
      await shot(page, `공부-${name}-대화`);
      await panel(page).getByRole("button", { name: "닫기" }).click();
      await next.click();
      await expect(check).toBeVisible();
    });
  });
}
