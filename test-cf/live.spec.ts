import { expect, test, type Browser, type Page } from "@playwright/test";
import { addVirtualAuthenticator } from "./passkey";
import { startServer, type Server } from "./server";

/** 두 기기: 한쪽에서 바꾼 것이 다른 쪽에 새로고침 없이 보인다 */

let server: Server;
test.beforeAll(async () => void (server = await startServer(8875, { seed: 1 })));
test.afterAll(() => server?.stop());

async function device(browser: Browser, viewport: { width: number; height: number }) {
  const page = await (await browser.newContext({ viewport })).newPage();
  const loads: string[] = [];
  page.on("request", (r) => r.url().endsWith("/api/workspace") && loads.push(r.url()));
  await addVirtualAuthenticator(page);
  const opened = page.waitForEvent("websocket", (ws) => ws.url().includes("/api/live"));
  await page.goto(`${server.origin}/?invite=${server.invite()}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "업무" })).toBeVisible();
  await opened;
  await page.waitForTimeout(500);
  return { page, loads };
}
const cell = (page: Page, name: string) => page.getByRole("region", { name: "칸반" }).getByRole("group", { name, exact: true });
const card = (page: Page, where: string, title: RegExp) => cell(page, where).getByRole("button", { name: title });
const middle = async (l: ReturnType<typeof cell>) => {
  const b = (await l.boundingBox())!;
  return [b.x + b.width / 2, b.y + b.height / 2] as const;
};
async function drag(page: Page, from: ReturnType<typeof cell>, to: ReturnType<typeof cell>) {
  const [x, y] = await middle(from);
  const target = await middle(to);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 12, y + 6, { steps: 3 });
  await page.mouse.move(...target, { steps: 12 });
  await page.mouse.up();
}

test("칸반을 옮기면 다른 기기에 바로 보이고, 열어 둔 창이 그것을 되돌리지 않고, 끊겼다 이어져도 따라잡는다", async ({ browser }) => {
  const pc = await device(browser, { width: 1440, height: 2000 });
  const pad = await device(browser, { width: 1180, height: 2000 });
  const [before, own] = [pad.loads.length, pc.loads.length];

  await drag(pc.page, card(pc.page, "대기 중", /경쟁사 3곳/), cell(pc.page, "진행 상"));
  await expect(card(pad.page, "진행 상", /경쟁사 3곳/)).toBeVisible({ timeout: 3_000 });
  expect(pad.loads.length).toBe(before + 1);
  // 바꾼 화면은 자기 것을 다시 받지 않는다
  expect(pc.loads.length).toBe(own);

  // 아이패드에서 창을 열어 둔 사이 PC가 상태를 바꾼다. 아이패드에서 이름만 고쳐 저장하면 PC가 바꾼 상태는 남는다
  await card(pad.page, "진행 상", /경쟁사 3곳/).click();
  const win = pad.page.getByRole("dialog", { name: "업무", exact: true });
  await win.getByLabel("업무 내용").fill("경쟁사 세 곳 비교");
  await drag(pc.page, card(pc.page, "진행 상", /경쟁사 3곳/), cell(pc.page, "리뷰 하"));
  await expect(card(pc.page, "리뷰 하", /경쟁사 3곳/)).toBeVisible();
  await pad.page.waitForTimeout(700);
  await expect(win.getByLabel("업무 내용")).toHaveValue("경쟁사 세 곳 비교");
  await win.getByRole("button", { name: "저장", exact: true }).click();
  await expect(card(pad.page, "리뷰 하", /경쟁사 세 곳/)).toBeVisible();
  await expect(card(pc.page, "리뷰 하", /경쟁사 세 곳/)).toBeVisible({ timeout: 3_000 });

  // 인터넷이 끊긴 사이 바뀐 것은 다시 이어질 때 받는다
  await pad.page.context().setOffline(true);
  await drag(pc.page, card(pc.page, "리뷰 하", /경쟁사 세 곳/), cell(pc.page, "대기 하"));
  await expect(card(pc.page, "대기 하", /경쟁사 세 곳/)).toBeVisible();
  await pad.page.context().setOffline(false);
  await pad.page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(card(pad.page, "대기 하", /경쟁사 세 곳/)).toBeVisible({ timeout: 15_000 });
});

test("연결은 로그인한 우리 화면만 열 수 있다", async ({ browser, page }) => {
  const status = async (p: Page, origin: string) => (await p.request.get(`${server.origin}/api/live`, { headers: { Origin: origin } })).status();
  expect(await status(page, server.origin)).toBe(401);
  const { page: mine } = await device(browser, { width: 1180, height: 900 });
  expect(await status(mine, "https://evil.example")).toBe(403);
  expect(await status(mine, server.origin)).toBe(426);
});
