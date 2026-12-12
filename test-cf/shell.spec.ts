import { expect, test as base, type Page } from "@playwright/test";
import type { Role } from "@/lib/role";
import { addVirtualAuthenticator } from "../e2e/passkey";
import { startServer, type Server } from "./server";

/** 공용 부품: 메뉴와 아래 탭, 일 / 공부 전환, 드롭다운과 시트를 키보드로 쓰기 */

const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
const PHONE = { width: 393, height: 759 };
let server: Server;
const test = base.extend<{ app: Page }>({
  /** 주인으로 로그인한 화면. 시험이 끝났을 때 화면 오류가 없어야 한다 */
  app: async ({ page }, run) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !(m.location().url.endsWith("/api/auth/me") && m.text().includes("401")) && errors.push(`${m.text()} ${m.location().url}`));
    await signIn(page, "owner");
    await expect(page.getByRole("link", { name: "설정" }).first()).toBeVisible();
    await run(page);
    expect(errors).toEqual([]);
  },
});
test.beforeAll(async () => void (server = await startServer(8795, { seed: 1 })));
test.afterAll(() => server?.stop());

async function signIn(page: Page, role: Role) {
  await addVirtualAuthenticator(page);
  await page.goto(`${server.origin}/?invite=${server.invite(role)}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
}
const mode = (page: Page) => page.getByRole("group", { name: "일과 공부 전환" });
const menu = (page: Page) => page.getByRole("navigation", { name: "메뉴" });

test("주인: 모든 화면 오른쪽 위 같은 자리에 일 / 공부 전환이 있고, 누르면 공부로 간다", async ({ app: page }) => {
  const places = new Set<string>();
  for (const path of ["/", "/tasks", "/wiki", "/wiki/corporate-card", "/wiki/cautions", "/memos", "/questions", "/questions/q1", "/reschedule", "/settings"]) {
    await page.goto(server.origin + path);
    await expect(mode(page).getByRole("link", { name: "일", exact: true })).toHaveAttribute("aria-current", "true");
    const box = (await mode(page).boundingBox())!;
    places.add(`${box.x},${box.y}`);
  }
  expect([...places]).toHaveLength(1);
  await mode(page).getByRole("link", { name: "공부" }).click();
  await expect(page).toHaveURL(`${server.origin}/study`);
});

test("공부만 하는 사람: 일 / 공부 전환이 없다", async ({ page }) => {
  await signIn(page, "study");
  await expect(page).toHaveURL(`${server.origin}/study`);
  for (const path of ["/", "/study", "/tasks"]) {
    await page.goto(server.origin + path);
    await expect(page).toHaveURL(`${server.origin}/study`);
    await expect(page.getByRole("heading", { name: "공부" })).toBeVisible();
    await expect(mode(page)).toHaveCount(0);
  }
});

test("드롭다운: 키보드로 열고 옮기고 고르고, Esc로 닫으면 초점이 버튼으로 돌아온다", async ({ app: page }) => {
  // 목데이터는 2026년 10월이라 이번 달 표가 비어 있다
  server.sql("update items set due = date('now', '+9 hours') where kind = 'task'");
  await page.goto(`${server.origin}/tasks`);
  await page.getByRole("button", { name: "데이터베이스" }).click();
  const button = page.getByRole("button", { name: /^우선순위 바꾸기/ }).first();
  const list = page.getByRole("listbox", { name: "우선순위 바꾸기" });
  const focused = page.locator(":focus");
  const options = list.getByRole("option");
  const before = (await button.textContent())!;

  await button.focus();
  await page.keyboard.press("ArrowDown");
  await expect(options).toHaveCount(6);
  await expect(focused).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(focused).toContainText("P5");
  await page.keyboard.press("ArrowDown");
  await expect(focused).toContainText("P0");
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(button).toBeFocused();
  expect(await button.textContent()).toBe(before);

  const target = before.includes("P4") ? "P5" : "P4";
  await page.keyboard.press("Enter");
  await page.keyboard.type(target);
  await expect(focused).toContainText(target);
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/rpc/saveItem"));
  await page.keyboard.press("Enter");
  expect((await saved).status()).toBe(200);
  await expect(list).toHaveCount(0);
  await expect(button).toBeFocused();
  // 목록을 눌러도 표의 줄을 누른 것이 되지 않는다
  await button.click();
  await options.filter({ hasText: "P3" }).click();
  await expect(list).toHaveCount(0);
  expect(page.url()).not.toContain("item=");
});

test("시트: 열리면 첫 칸에 초점, 안에서 여러 개를 고르고, Esc는 위에 뜬 것부터 닫는다", async ({ app: page }) => {
  await page.goto(`${server.origin}/wiki/cautions`);
  const open = page.getByRole("button", { name: "추가", exact: true });
  const sheet = page.getByRole("dialog", { name: "주의할 점 추가" });
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(sheet.getByLabel("주의할 점", { exact: true })).toBeFocused();

  const tags = sheet.getByRole("button", { name: /^태그/ });
  await tags.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  await expect(page.getByRole("option", { selected: true })).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(tags).toBeFocused();
  await expect(tags).toContainText("2개");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(open).toBeFocused();

  // 바깥을 누르면 닫힌다. 안에서 누른 채 밖에서 떼면 닫히지 않는다
  await open.click();
  const box = (await sheet.boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x - 60, box.y + 60);
  await page.mouse.up();
  await expect(sheet).toBeVisible();
  await page.mouse.click(box.x - 60, box.y + 60);
  await expect(sheet).toHaveCount(0);
});

test("메뉴: Ctrl + \\로 접으면 아이콘만 남고, 새로고침해도 접혀 있다", async ({ app: page }) => {
  const tasks = menu(page).getByRole("link", { name: "작업", exact: true });
  const width = async () => (await tasks.boundingBox())!.width;
  expect(await width()).toBeGreaterThan(150);
  await page.keyboard.press("Control+\\");
  await expect.poll(width).toBeLessThan(60);
  await page.reload();
  await expect.poll(width).toBeLessThan(60);
  await page.getByRole("button", { name: "메뉴 펼치기" }).click();
  await expect.poll(width).toBeGreaterThan(150);
});

test("폰: 아래 탭과 더보기로 모든 화면에 가고, 빠른 메모는 시트로 뜬다", async ({ app: page }) => {
  await page.setViewportSize(PHONE);
  await page.goto(server.origin);
  await expect(menu(page).getByRole("link")).toHaveText(["오늘", "작업", "위키", "메모"]);
  await expect(mode(page)).toBeVisible();
  for (const [name, path] of [["작업", "/tasks"], ["메모", "/memos"]] as const) {
    await menu(page).getByRole("link", { name }).click();
    await expect(page).toHaveURL(server.origin + path);
    await expect(menu(page).getByRole("link", { name })).toHaveAttribute("aria-current", "page");
  }
  const more = page.getByRole("button", { name: "더보기" });
  for (const [name, path] of [["질문 기록", "/questions"], [/^재배치 제안 \d+건/, "/reschedule"], ["설정", "/settings"]] as const) {
    await more.click();
    await page.getByRole("dialog", { name: "더보기" }).getByRole("link", { name }).click();
    await expect(page).toHaveURL(server.origin + path);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(more).toHaveAttribute("aria-current", "true");
  }
  await more.click();
  await page.screenshot({ path: `${SHOTS}/20-폰-더보기.png` });
  await page.getByRole("button", { name: "닫기" }).click();

  await page.getByRole("button", { name: "빠른 메모" }).click();
  const memo = page.getByRole("dialog", { name: "빠른 메모" });
  await expect(memo.getByRole("textbox", { name: "메모" })).toBeFocused();
  // 올라오는 움직임(0.2초)이 끝난 자리
  const place = async () => {
    const box = (await memo.boundingBox())!;
    return [box.x, box.width, Math.round(box.y + box.height)];
  };
  await expect.poll(place).toEqual([0, PHONE.width, PHONE.height]);
  await page.keyboard.press("Escape");
  await expect(memo).toHaveCount(0);
});
