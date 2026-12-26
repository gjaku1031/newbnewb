import { expect, test as base, type Page } from "@playwright/test";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import { addVirtualAuthenticator } from "./passkey";
import { startServer, type Server } from "./server";

/** Claude가 없어도 쓰는 일상 기능: 위키 주석, 설정, 메모 — 누르고, 새로고침해도 남는지 */

const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
const REPORT = "weekly-report";
const CARD = "corporate-card";

let server: Server;
const test = base.extend<{ app: Page }>({
  /** 로그인한 화면. 시험이 끝났을 때 화면 오류가 없어야 한다 */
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
test.beforeAll(async () => void (server = await startServer(8797, { seed: 1 })));
test.afterAll(() => server?.stop());

const workspace = async (page: Page) => (await (await page.request.get(`${server.origin}/api/workspace`)).json()) as WorkspaceSnapshot;
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });
/** 누르고 그 저장이 끝날 때까지 */
async function saves(page: Page, name: string, act: () => Promise<unknown>) {
  const done = page.waitForResponse((r) => r.url().endsWith(`/api/rpc/${name}`));
  await act();
  expect((await done).status(), name).toBe(200);
}
test("주석: 달고 고치고 지운다", async ({ app: page }) => {
  await page.goto(`${server.origin}/wiki/${REPORT}`);
  const panel = page.getByRole("region", { name: "주석" });
  await panel.getByRole("button", { name: "문서에 주석" }).click();
  await panel.getByLabel("주석 내용").fill("예시를 하나 더 넣어 주세요");
  await saves(page, "addComment", () => panel.getByRole("button", { name: "추가", exact: true }).click());
  await page.reload();
  await panel.getByText("예시를 하나 더 넣어 주세요").hover();
  await panel.getByRole("button", { name: "주석 수정", exact: true }).click();
  await panel.getByLabel("주석 내용").fill("예시를 두 개 넣어 주세요");
  await saves(page, "updateComment", () => panel.getByRole("button", { name: "저장", exact: true }).click());
  await page.reload();
  await expect(panel.getByText("예시를 두 개 넣어 주세요")).toBeVisible();
  // 반영은 채팅에서 부탁한다
  await expect(page.getByRole("button", { name: /반영 요청/ })).toHaveCount(0);
  await shot(page, "9-주석");
  await panel.getByText("예시를 두 개 넣어 주세요").hover();
  await saves(page, "deleteComment", () => panel.getByRole("button", { name: "주석 삭제", exact: true }).click());
  await page.reload();
  await expect(panel.getByRole("heading", { name: "주석 0" })).toBeVisible();
  await expect(panel.getByText("예시를 두 개 넣어 주세요")).toHaveCount(0);
  expect((await workspace(page)).wiki.comments.filter((c) => c.slug === REPORT && c.status === "open")).toEqual([]);
});

test("설정: 매일 읽는 시각이 남는다", async ({ app: page }) => {
  await page.goto(`${server.origin}/settings`);
  const time = page.locator('input[type="time"]');
  await time.fill("07:30");
  await saves(page, "saveSettings", () => time.blur());
  await expect(page.getByText("저장했어요")).toBeVisible();
  await page.reload();
  await expect(time).toHaveValue("07:30");
  // 화면 주석 도구는 개발할 때만
  expect(await page.locator("[data-feedback-toolbar], [class*=agentation]").count()).toBe(0);
});

test.describe("폰", () => {
  test.use({ viewport: { width: 393, height: 759 }, hasTouch: true, isMobile: true });

  test("위키: 문단을 누르면 주석 버튼이 나오고, 시트에서 쓴 주석이 남는다", async ({ app: page }) => {
    await page.goto(`${server.origin}/wiki/ppt-template-rules`);
    const line = page.locator(".prose-wiki li").first();
    const button = line.getByRole("button", { name: /에 주석$/ });
    await expect(button).toHaveCSS("opacity", "0");
    await line.tap({ position: { x: 40, y: 12 } });
    await expect(button).toHaveCSS("opacity", "1");
    await button.tap();
    const sheet = page.getByRole("dialog", { name: "주석" });
    await expect(sheet.getByLabel("주석 내용")).toBeFocused();
    await sheet.getByLabel("주석 내용").fill("폰에서 단 주석");
    await saves(page, "addComment", () => sheet.getByRole("button", { name: "추가", exact: true }).tap());
    await expect(sheet).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("region", { name: "주석" }).getByText("폰에서 단 주석")).toBeVisible();
  });

  test("위키: 목차 시트에서 찾아 다른 문서로 가면 시트가 닫힌다", async ({ app: page }) => {
    await page.goto(`${server.origin}/wiki/ppt-template-rules`);
    await page.getByRole("button", { name: "목차", exact: true }).tap();
    const sheet = page.getByRole("dialog", { name: "위키 목차" });
    await sheet.getByLabel("위키 검색").fill("없는 문서 이름");
    await expect(sheet.getByText("찾는 페이지가 없어요")).toBeVisible();
    await sheet.getByLabel("위키 검색").fill("법인카드");
    await sheet.getByRole("link", { name: /법인카드 사용 규정/ }).tap();
    await expect(page).toHaveURL(`${server.origin}/wiki/${CARD}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("법인카드 사용 규정");
    await expect(sheet).toHaveCount(0);
  });

  test("메모: 빠른 메모 시트에서 쓴 메모가 남고, 지우면 없어진다", async ({ app: page }) => {
    await page.goto(`${server.origin}/wiki`);
    await page.getByRole("button", { name: "빠른 메모" }).tap();
    const sheet = page.getByRole("dialog", { name: "빠른 메모" });
    await sheet.getByLabel("메모").fill("폰에서 쓴 메모");
    await sheet.getByRole("button", { name: "메모", exact: true }).tap();
    await expect(sheet).toHaveCount(0);
    await page.getByRole("link", { name: "보기", exact: true }).tap();
    const memo = page.locator("article").filter({ hasText: "폰에서 쓴 메모" });
    // 시험 서버에는 실행기가 없다
    await expect(memo).toContainText("나중에 정리돼요");
    await saves(page, "deleteMemo", () => memo.getByRole("button", { name: "메모 삭제" }).tap());
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "메모" })).toBeVisible();
    await expect(memo).toHaveCount(0);
  });
});
