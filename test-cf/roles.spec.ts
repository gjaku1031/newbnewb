import { expect, test, type Page } from "@playwright/test";
import { addVirtualAuthenticator } from "./passkey";
import { startServer, type Server } from "./server";

/** 공부만 하는 사람(study)에게 newb 화면이 보이지 않는지, 주인은 양쪽을 오갈 수 있는지 */

const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
let server: Server;
test.beforeAll(async () => void (server = await startServer(8796, { seed: 1 })));
test.afterAll(() => server?.stop());

/** 이 화면이 부른 API 주소 */
function apiCalls(page: Page) {
  const calls: string[] = [];
  page.on("request", (r) => {
    const { pathname } = new URL(r.url());
    if (pathname.startsWith("/api/")) calls.push(pathname);
  });
  return calls;
}

/** links: 있어도 되는 링크의 이름 (주인에게만 보이는 일 / 공부 전환) */
async function expectOnlyStudy(page: Page, links: string[] = []) {
  await expect(page).toHaveURL(`${server.origin}/study`);
  await expect(page.getByRole("heading", { name: "공부" })).toBeVisible();
  // newb의 메뉴는 없다 (공부 메뉴는 따로 있다)
  await expect(page.getByRole("navigation", { name: "메뉴", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link")).toHaveText(links);
  await expect(page.getByRole("button", { name: /메모/ })).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(/법인카드|한빛물산|위키/);
}

test("study 초대로 등록하면 공부 화면만 나오고, 어느 주소를 열어도 newb 화면이나 작업공간을 부르지 않는다", async ({ page }) => {
  const calls = apiCalls(page);
  await addVirtualAuthenticator(page);
  await page.goto(`${server.origin}/study?invite=${server.invite("study")}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expectOnlyStudy(page);
  await page.screenshot({ path: `${SHOTS}/6-공부-자료-없음.png` });

  for (const path of ["/", "/tasks", "/tasks?item=i1", "/wiki", "/wiki/corporate-card", "/memos", "/alerts", "/settings"]) {
    await page.goto(server.origin + path);
    await expectOnlyStudy(page);
  }

  await page.getByRole("button", { name: "로그아웃" }).click();
  await page.getByRole("button", { name: "Passkey로 로그인" }).click();
  await expectOnlyStudy(page);
  expect(calls.filter((c) => !/^\/api\/(auth|study)\//.test(c))).toEqual([]);
});

test("주인은 공부 화면을 열 수 있고, newb로 돌아오면 작업공간이 나온다", async ({ page }) => {
  const calls = apiCalls(page);
  await addVirtualAuthenticator(page);
  await page.goto(`${server.origin}/study?invite=${server.invite("owner")}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expectOnlyStudy(page, ["일", "공부"]);
  expect(calls).not.toContain("/api/workspace");
  await page.getByRole("link", { name: "일", exact: true }).click();
  await expect(page).toHaveURL(`${server.origin}/tasks`);
  await page.goto(`${server.origin}/wiki`);
  await expect(page.getByRole("link", { name: /법인카드 사용 규정/ }).first()).toBeVisible();

  // 설정에서 공부용 Passkey를 알아볼 수 있다
  server.sql("insert into passkeys (id, public_key, device_type, backed_up, name, role) values ('study-key', 'AA', 'multiDevice', 1, 'iPad', 'study')");
  await page.goto(`${server.origin}/settings`);
  await expect(page.getByRole("listitem").filter({ hasText: "공부만" }).filter({ hasText: "iPad" })).toHaveCount(1);
});
