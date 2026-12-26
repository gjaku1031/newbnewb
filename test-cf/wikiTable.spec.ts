import { expect, test } from "@playwright/test";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import { addVirtualAuthenticator } from "./passkey";
import { startServer, type Server } from "./server";

/** 위키 본문의 표: 그려지고, 줄마다 주석을 달 수 있고, 폰에서는 표만 옆으로 밀린다 */

let server: Server;
test.beforeAll(async () => void (server = await startServer(8857, { seed: 1 })));
test.afterAll(() => server?.stop());

const BODY = `## 단가
| 횟수 | 과목 | 단가 |
|---|---|---:|
| 4회 | **가베** \\| 미술 | 8,750 |
| 8회 | [[erp-expense]] | 5,625 |
| 12회 | 빈 칸 |

| 표가 아닌 줄 |

끝 문단`;

test("표를 그리고 줄에 주석을 단다", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !m.text().includes("401") && errors.push(m.text()));
  await addVirtualAuthenticator(page);
  await page.goto(`${server.origin}/?invite=${server.invite()}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expect(page.getByRole("link", { name: "설정" }).first()).toBeVisible();
  await page.route("**/api/workspace", async (route) => {
    const res = await route.fetch();
    if (!res.ok()) return route.fulfill({ response: res });
    const json = (await res.json()) as WorkspaceSnapshot;
    json.wiki.pages.find((p) => p.slug === "weekly-report")!.body = BODY;
    await route.fulfill({ response: res, json });
  });
  await page.goto(`${server.origin}/wiki/weekly-report`);

  const table = page.getByRole("table");
  await expect(table).toHaveCount(1);
  await expect(table.getByRole("columnheader")).toHaveText([/^횟수/, /^과목/, /^단가/]);
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await expect(table.getByRole("cell", { name: "가베 | 미술" }).locator("strong")).toHaveText("가베");
  await expect(table.getByRole("link")).toHaveAttribute("href", /\/wiki\/erp-expense/);
  await expect(table.locator("tbody tr").first().locator("td").last()).toHaveCSS("text-align", "right");
  await expect(page.getByText("| 표가 아닌 줄 |")).toBeVisible();
  await expect(page.getByText("끝 문단")).toBeVisible();

  const row = table.locator("tbody tr").first();
  await row.hover();
  await row.getByRole("button", { name: /주석/ }).click();
  const panel = page.getByRole("region", { name: "주석" });
  await panel.getByLabel("주석 내용").fill("단가를 확인해 주세요");
  await panel.getByRole("button", { name: "추가", exact: true }).click();
  await expect(panel.getByText("4회 가베 | 미술 8,750")).toBeVisible();
  // 인용문을 본문에서 찾아 칠한다
  await expect.poll(() => page.evaluate(() => CSS.highlights.get("wiki-comment")?.size)).toBe(1);

  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  expect(errors).toEqual([]);
});

test("홈: 별을 누른 글과 확인할 글이 모이고, 상자와 이어지는 번호를 그린다", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await addVirtualAuthenticator(page);
  await page.goto(`${server.origin}/?invite=${server.invite()}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expect(page.getByRole("link", { name: "설정" }).first()).toBeVisible();
  await page.route("**/api/workspace", async (route) => {
    const res = await route.fetch();
    if (!res.ok()) return route.fulfill({ response: res });
    const json = (await res.json()) as WorkspaceSnapshot;
    json.wiki.pages.find((p) => p.slug === "weekly-report")!.body = "## 1단계. 신청\n\n1. 신청서를 쓴다\n   - 두 장\n2. 제출한다\n\n> 🚨 마감을 넘기지 않는다\n\n3. 사본을 받는다\n\n> ⚠️ 원본과 헷갈리지 않는다\n\n## 확인할 것\n\n- **충돌**: 마감이 서로 다름\n- 누구에게 내나?";
    await route.fulfill({ response: res, json });
  });
  await page.goto(`${server.origin}/wiki/weekly-report`);
  const body = page.locator(".prose-wiki");
  await expect(body.getByRole("note")).toHaveText([/마감을 넘기지 않는다/, /원본과 헷갈리지 않는다/]);
  await expect(body.getByRole("note").first()).toHaveAttribute("data-level", "danger");
  await expect(body.locator("ol > li > [data-mark='3']")).toContainText("사본을 받는다");
  await page.screenshot({ path: `${process.env.SHOTS_DIR ?? "test-results/cf/shots"}/w1-상자.png` });
  const title = await page.getByRole("heading", { level: 1 }).innerText();
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/rpc/starPage"));
  await page.getByRole("button", { name: "즐겨찾기" }).click();
  expect((await saved).status()).toBe(200);

  for (const [name, width] of [["pc", 1500], ["폰", 393]] as const) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto(`${server.origin}/wiki`);
    const home = page.getByRole("main");
    await expect(home.locator("[data-favorites] a")).toHaveCount(1);
    expect(title).toContain((await home.locator("[data-favorites] a > span > span").first().innerText()).trim());
    await expect(home.getByRole("link", { name: /확인할 것 모음/ })).toContainText("2건");
    await expect(home.getByText("충돌 1")).toBeVisible();
    if (name === "폰") expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${process.env.SHOTS_DIR ?? "test-results/cf/shots"}/w2-홈-${name}.png` });
  }
  await page.getByRole("link", { name: /확인할 것 모음/ }).click();
  await expect(page).toHaveURL(/\/wiki\/check$/);
  await expect(page.getByRole("link", { name: /누구에게 내나/ })).toBeVisible();
  await page.screenshot({ path: `${process.env.SHOTS_DIR ?? "test-results/cf/shots"}/w3-모음.png` });
  await page.getByRole("link", { name: /마감이 서로 다름/ }).click();
  await expect(page).toHaveURL(/\/wiki\/weekly-report$/);
  expect(errors).toEqual([]);
});
