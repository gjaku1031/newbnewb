import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import { addVirtualAuthenticator } from "./passkey";
import { fakeChat } from "./fake/chatd";
import { client, startServer, type Server } from "./server";

/** 업무 화면의 채팅: 세션 목록 → 새로 묻기·이어 묻기·사본·지우기, '/' 명령, 모델과 effort, 서버가 꺼졌을 때, 주인만 (claude는 가짜) */

const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
const { defaultBrowserType: _, ...phone } = devices["iPhone 15"];
void _;
const [OLD, OPEN] = ["11111111", "22222222"].map((n) => `${n}-1111-4111-8111-111111111111`);
let server: Server;
let chat: Awaited<ReturnType<typeof fakeChat>>;

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  chat = await fakeChat();
  for (const [id, text] of [[OLD, "배포는 어떻게 해?"], [OPEN, "터미널에서 하던 일"]]) writeFileSync(join(chat.dir("work"), `${id}.jsonl`), JSON.stringify({ type: "user", message: { content: text } }) + "\n");
  chat.open(OPEN);
  server = await startServer(8875, { seed: 1, args: chat.vars });
  chat.connect(server.origin);
});
test.afterAll(async () => {
  server?.stop();
  await chat?.close();
});

const button = (page: Page) => page.getByRole("button", { name: "Claude에게 묻기" });
const memoButton = (page: Page) => page.getByRole("button", { name: "빠른 메모" });
/** 둘이 겹치지 않는다 */
async function apart(a: Locator, b: Locator) {
  const [x, y] = [(await a.boundingBox())!, (await b.boundingBox())!];
  expect(x.x + x.width <= y.x || y.x + y.width <= x.x || x.y + x.height <= y.y || y.y + y.height <= x.y, JSON.stringify([x, y])).toBe(true);
}

/** 로그인하고 채팅을 연다 */
async function signIn(page: Page) {
  await addVirtualAuthenticator(page);
  await page.goto(`${server.origin}/?invite=${server.invite()}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expect(page.getByRole("link", { name: "설정" }).first()).toBeVisible();
  await button(page).click();
}

test("새로 묻고, 목록에서 이어 묻고, 열려 있는 것은 사본으로, 지우면 사라진다", async ({ page }) => {
  await signIn(page);
  const list = page.getByRole("list", { name: "대화 목록" });
  const log = page.getByRole("log", { name: "대화" });
  const field = page.getByRole("combobox", { name: "질문" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByRole("listitem").filter({ hasText: "터미널에서" })).toContainText("사용 중");
  await page.screenshot({ path: `${SHOTS}/w1-채팅-목록.png` });

  await page.getByRole("button", { name: "새 대화" }).click();
  await field.fill("안녕");
  await field.press("Enter");
  await expect(log).toContainText("답: 안녕");
  await expect(log).toHaveAttribute("aria-busy", "false");
  await field.fill("또 물음");
  await field.press("Enter");
  await expect(log).toContainText("답: 또 물음");
  await expect(log).toContainText("답: 안녕");
  await page.screenshot({ path: `${SHOTS}/w2-채팅-대화.png` });

  // 답하는 중에 멈춘다
  await field.fill("느리게");
  await field.press("Enter");
  await expect(log).toContainText("찾아볼게요");
  await page.getByRole("button", { name: /멈추기|그만/ }).click();
  await expect(log).toHaveAttribute("aria-busy", "false");

  await page.getByRole("button", { name: "대화 목록" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await list.getByRole("button", { name: /터미널에서/ }).click();
  await expect(page.getByText("여기서 물으면 사본으로 이어 가요")).toBeVisible();
  await field.fill("이어서");
  await field.press("Enter");
  await expect(log).toContainText("답: 이어서");
  await page.getByRole("button", { name: "대화 목록" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(4);

  await list.getByRole("button", { name: "배포는 어떻게 해? 지우기" }).click();
  await list.getByRole("button", { name: "취소" }).click();
  await list.getByRole("button", { name: "배포는 어떻게 해? 지우기" }).click();
  await list.getByRole("button", { name: "지우기", exact: true }).click();
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(list).not.toContainText("배포는");
});

test("'/'를 치면 명령이 뜨고 골라서 쓴다. 모델과 effort는 받아 온 목록에서 고르고, 고른 것이 남는다", async ({ page }) => {
  await signIn(page);
  const log = page.getByRole("log", { name: "대화" });
  const field = page.getByRole("combobox", { name: "질문" });
  const menu = page.getByRole("listbox", { name: "명령" });
  await page.getByRole("button", { name: "새 대화" }).click();
  await field.pressSequentially("/");
  await expect(menu.getByRole("option")).toHaveCount(4);
  await expect(menu).not.toContainText("config");
  await page.screenshot({ path: `${SHOTS}/w3-채팅-명령.png` });
  // Esc는 목록만 닫는다
  await field.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(field).toBeVisible();
  await field.pressSequentially("con");
  await field.press("Enter");
  await expect(log.getByRole("cell", { name: "1.1k" })).toBeVisible();
  await expect(log).toContainText("/context");
  await page.screenshot({ path: `${SHOTS}/w4-채팅-context.png` });
  // 뒤에 적을 것이 있으면 적는 칸에 넣어 준다
  await field.fill("/rev");
  await menu.getByRole("option", { name: /tools:review/ }).click();
  await expect(field).toHaveValue("/tools:review ");
  await field.pressSequentially("이 글");
  await field.press("Enter");
  await expect(log).toContainText("답: /tools:review 이 글");

  const [model, effort] = [page.getByLabel("모델"), page.getByLabel("effort")];
  await expect(model).toHaveValue("big");
  await expect(effort).toHaveValue("high");
  await effort.selectOption("low");
  await field.fill("하나");
  await field.press("Enter");
  await expect(log).toContainText("답: 하나");
  expect(chat.last().applied).toEqual({ model: "big", effort: "low" });
  // effort를 고를 수 없는 모델이면 그 칸이 없다
  await model.selectOption({ label: "Small 9" });
  await expect(effort).toHaveCount(0);
  await page.reload();
  await button(page).click();
  await expect(log).toContainText("답: 하나");
  await expect(model).toHaveValue("small");
  await field.fill("둘");
  await field.press("Enter");
  await expect(log).toContainText("답: 둘");
  expect(chat.last().applied.model).toBe("small");
  await field.fill("/clear");
  await field.press("Enter");
  await expect(page.getByRole("heading", { name: "새 대화" })).toBeVisible();
  await expect(log).not.toContainText("답: 둘");
});

test.describe("폰", () => {
  test.use(phone);
  test("시트 안에서 명령을 눌러 고르고, 옆으로 넘치지 않는다", async ({ page }) => {
    await signIn(page);
    await page.getByRole("button", { name: "새 대화" }).click();
    const field = page.getByRole("combobox", { name: "질문" });
    await field.fill("/");
    await page.screenshot({ path: `${SHOTS}/w5-폰-채팅-명령.png` });
    await page.getByRole("option", { name: /context/ }).tap();
    await expect(page.getByRole("log", { name: "대화" }).getByRole("cell", { name: "1.1k" })).toBeVisible();
    await expect(page.getByLabel("모델")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/w6-폰-채팅.png` });
  });
});

test("위키를 보며 주석을 반영해 달라고 하면 묻고, 초안을 확정하면 글이 바뀌고 주석이 지워진다. 되돌리면 함께 돌아온다", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signIn(page);
  const wiki = async () => ((await (await page.request.get(`${server.origin}/api/workspace`)).json()) as WorkspaceSnapshot).wiki;
  const old = (await wiki()).pages[0];
  const lines = old.body.split("\n");
  await page.request.post(`${server.origin}/api/rpc/addComment`, { headers: { origin: server.origin }, data: [{ id: "spec1", slug: old.slug, anchor: { quote: lines[0], line: 0 }, text: "첫 줄을 고쳐 주세요" }] });
  await page.goto(`${server.origin}/wiki/${old.slug}`);
  await button(page).click();
  const win = page.getByRole("dialog");
  const log = page.getByRole("log", { name: "대화" });
  const field = page.getByRole("combobox", { name: "질문" });
  await page.getByRole("button", { name: "새 대화" }).click();
  await expect(win).toContainText(`‘${old.title}’ 글을 같이 봐요`);

  // 애매하면 버튼으로 묻는다
  chat.offerChoices(["40개", "30개"]);
  await field.fill("주석 반영해 줘");
  await field.press("Enter");
  await expect(log.getByRole("group", { name: "고를 답" }).getByRole("button")).toHaveText(["40개", "30개"]);
  expect((chat.last().content as { text: string }[])[0].text).toContain(`slug="${old.slug}"`);
  await page.screenshot({ path: `${SHOTS}/w7-위키-고르기.png` });
  chat.offerChoices(null);
  const draft = { slug: old.slug, title: old.title, category: old.category, summary: old.summary, body: ["고친 첫 줄", ...lines.slice(1)].join("\n") };
  chat.wiki({ reads: [null, old.slug], draft });
  await log.getByRole("button", { name: "40개" }).click();
  const made = log.getByRole("region", { name: "위키 초안" });
  await expect(made).toContainText("바뀌는 줄 1개");
  await expect(made).toContainText("확정하면 반영한 주석 1개를 지워요");
  await expect(made.locator("[data-fresh]")).toHaveText(["고친 첫 줄"]);
  expect((await wiki()).pages.find((p) => p.slug === old.slug)!.body).toBe(old.body);
  await page.screenshot({ path: `${SHOTS}/w8-위키-초안.png` });

  // 다시 열어도 초안이 남아 있다
  await page.reload();
  await button(page).click();
  await made.getByRole("button", { name: "확정" }).click();
  const kept = log.getByRole("region", { name: "위키에 넣은 글" });
  await expect(kept).toContainText("넣었어요");
  await expect(page.getByRole("main")).toContainText("고친 첫 줄");
  expect((await wiki()).comments.some((c) => c.id === "spec1")).toBe(false);
  await page.screenshot({ path: `${SHOTS}/w9-위키-확정.png` });
  await kept.getByRole("button", { name: "되돌리기" }).click();
  await expect(made.getByRole("button", { name: "확정" })).toBeVisible();
  const back = await wiki();
  expect([back.pages.find((p) => p.slug === old.slug)!.body, back.comments.some((c) => c.id === "spec1")]).toEqual([old.body, true]);

  // 그사이 글이 바뀌었으면 덮지 않고 까닭을 보인다
  chat.wiki(null);
  server.sql(`update wiki_pages set body = body || ' 더' where slug = '${old.slug}'`);
  await made.getByRole("button", { name: "확정" }).click();
  await expect(made.getByRole("alert")).toContainText("그사이 위키가 바뀌었어요");
  expect(errors).toEqual([]);
});

test("서버가 꺼져 있으면 까닭을 보이고, 켜지면 다시 불러온다. 로그인하지 않으면 부를 수 없다", async ({ page }) => {
  await chat.stop();
  await signIn(page);
  await expect(page.getByRole("alert").filter({ hasText: "연결되지 않았어요" })).toBeVisible();
  await chat.restart();
  await page.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(page.getByRole("list", { name: "대화 목록" })).toBeVisible();
  const c = client(server.origin);
  expect((await c.call("/api/claude/work/sessions")).status).toBe(401);
  expect((await c.call("/api/claude/work/ask", { text: "안녕" })).status).toBe(401);
});

test("쓰던 빠른 메모를 가리거나 닫지 않고, 닫으면 초점이 버튼으로 돌아온다", async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole("button", { name: "새 대화" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  await apart(button(page), memoButton(page));
  await memoButton(page).click();
  const memo = page.getByRole("dialog", { name: "빠른 메모" });
  await memo.getByRole("textbox").fill("쓰던 메모");
  await button(page).click();
  const chatWindow = page.getByRole("dialog", { name: "Claude" });
  await apart(chatWindow, memo);
  await page.keyboard.press("Escape");
  await expect(chatWindow).toHaveCount(0);
  await expect(memo.getByRole("textbox")).toHaveValue("쓰던 메모");
});

test.describe("폰", () => {
  test.use({ viewport: { width: 393, height: 759 }, hasTouch: true, isMobile: true });
  test("화면을 채우고, 옆으로 넘치지 않는다", async ({ page }) => {
    await signIn(page);
    await expect(page.getByRole("list", { name: "대화 목록" })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/w3-폰-채팅.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
    await page.goBack();
    await expect(page.getByRole("list", { name: "대화 목록" })).toHaveCount(0);
    await apart(button(page), memoButton(page));
    await apart(button(page), page.getByRole("navigation", { name: "메뉴" }).last());
  });
});
