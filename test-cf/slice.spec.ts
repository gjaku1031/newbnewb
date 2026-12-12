import { expect, test, type Page } from "@playwright/test";
import { addVirtualAuthenticator } from "../e2e/passkey";
import { startServer, type Server } from "./server";

/** 얇은 한 줄기: Passkey 로그인 → 작업공간 → 할 일 저장 → 새로고침해도 남음. 정적 화면 + 로컬 workerd + D1 */

const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
/** 목데이터에 있는 글자 — 로그인 전에는 어디에도 나오면 안 된다 */
const PERSONAL = ["법인카드 사용 규정", "한빛물산", "주간 업무 보고 작성법", "비공개 이름", "비공개 메모"];

let server: Server;
test.beforeAll(async () => void (server = await startServer(8798, { seed: 1 })));
test.afterAll(() => server?.stop());

const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });

test("로그인 전에는 어느 화면을 열어도 로그인 화면뿐이고, 받은 파일에 개인 데이터가 없다", async ({ page }) => {
  const urls = new Set<string>();
  page.on("request", (r) => r.method() === "GET" && r.url().startsWith(server.origin) && urls.add(r.url()));
  for (const path of ["/", "/tasks", "/wiki", "/wiki/corporate-card", "/questions/q1", "/settings"]) {
    await page.goto(server.origin + path);
    await expect(page.getByRole("button", { name: "Passkey로 로그인" })).toBeVisible();
  }
  await shot(page, "1-로그인-전");
  expect(urls.size).toBeGreaterThan(20);
  // 브라우저가 받아 간 주소를 로그인 없이 하나씩 다시 받아 내용을 본다
  for (const url of urls) {
    const res = await page.request.get(url);
    if (url.includes("/api/")) expect(res.status(), url).toBe(401);
    const text = await res.text();
    for (const word of PERSONAL) expect(text, `${url}에 "${word}"`).not.toContain(word);
  }
});

test("초대로 Passkey 등록 → 할 일 저장 → 새로고침 → 로그아웃 → 다시 로그인해도 남아 있다", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    // 로그인 전에 누구인지 묻는 요청의 401만 정상 (로그인 전에는 작업공간을 부르지 않는다)
    if (m.type() === "error" && !(m.location().url.endsWith("/api/auth/me") && m.text().includes("401"))) errors.push(`${m.text()} ${m.location().url}`);
  });
  await addVirtualAuthenticator(page);

  await page.goto(`${server.origin}/?invite=${server.invite()}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expect(page.getByRole("link", { name: "설정" }).first()).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
  await shot(page, "2-등록-뒤-오늘");

  const title = "workerd에서 만든 할 일";
  await page.getByRole("link", { name: "작업", exact: true }).first().click();
  await page.getByRole("button", { name: "새 항목", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "새 항목" });
  await dialog.getByLabel("제목").fill(title);
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/rpc/saveItem"));
  await dialog.getByRole("button", { name: "만들기" }).click();
  expect((await saved).status()).toBe(200);
  const panel = page.getByRole("dialog", { name: title });
  await expect(panel).toBeVisible();
  const workspace = await (await page.request.get(`${server.origin}/api/workspace`)).json();
  const item = workspace.items.find((i: { title: string }) => i.title === title);
  expect(item).toBeDefined();
  const itemUrl = `${server.origin}/tasks?item=${item.id}`;

  await page.goto(itemUrl);
  await page.reload();
  await expect(panel).toBeVisible();
  await shot(page, "3-저장하고-새로고침");

  await page.goto(`${server.origin}/settings`);
  await expect(page.getByRole("listitem").filter({ hasText: "지금 이 로그인" })).toHaveCount(1);
  await expect(page.getByText("API 키 없음", { exact: true })).toBeVisible();
  await shot(page, "4-설정");
  // 화면에는 로그아웃이 없다. 로그인이 끝난 것은 남겨 둔 API로 만든다
  await expect(page.getByRole("button", { name: "로그아웃" })).toHaveCount(0);
  expect(await page.evaluate(async () => (await fetch("/api/auth/logout", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status)).toBe(200);
  await page.reload();
  await expect(page.getByRole("button", { name: "Passkey로 로그인" })).toBeVisible();
  expect((await page.request.get(`${server.origin}/api/workspace`)).status()).toBe(401);

  await page.getByRole("button", { name: "Passkey로 로그인" }).click();
  await expect(page.getByRole("link", { name: "설정" }).first()).toBeVisible();
  await page.goto(itemUrl);
  await expect(panel).toBeVisible();

  // 상세 주소: 눌러서 이동 · 바로 열기 · 새로고침 모두 같은 화면과 제목
  await page.goto(`${server.origin}/wiki`);
  await page.getByRole("link", { name: /법인카드 사용 규정/ }).first().click();
  await expect(page).toHaveURL(/\/wiki\/corporate-card$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("법인카드 사용 규정");
  await expect(page).toHaveTitle("법인카드 사용 규정 · 위키 · newb");
  await shot(page, "5-위키-문서");
  await page.getByRole("link", { name: /ERP 경비 처리 방법/ }).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("ERP 경비 처리 방법");
  await expect(page).toHaveTitle("ERP 경비 처리 방법 · 위키 · newb");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("ERP 경비 처리 방법");
  await expect(page).toHaveTitle("ERP 경비 처리 방법 · 위키 · newb");
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("법인카드 사용 규정");
  // 문서를 떠나면 제목도 다음 화면 것으로
  await page.getByRole("link", { name: "메모", exact: true }).first().click();
  await expect(page).toHaveURL(/\/memos$/);
  await expect(page).not.toHaveTitle(/위키/);

  for (const path of ["/", "/tasks", "/wiki/cautions", "/memos", "/questions", "/reschedule"]) {
    expect((await page.goto(server.origin + path))?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  }
  await page.goto(`${server.origin}/questions`);
  await page.locator('a[href^="/questions/"]').first().click();
  await expect(page).toHaveURL(/\/questions\/[\w-]+$/);
  await expect(page.getByText("확신도")).toHaveCount(1);

  expect(errors).toEqual([]);
});
