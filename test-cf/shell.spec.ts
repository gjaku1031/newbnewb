import { expect, test as base, type Page } from "@playwright/test";
import type { Role } from "@/lib/role";
import { addVirtualAuthenticator } from "./passkey";
import { startServer, type Server } from "./server";

/** 공용 부품: 메뉴와 아래 탭, 일 / 공부 전환, 드롭다운과 시트를 키보드로 쓰기 */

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

test("주인: 모든 화면의 메뉴 접기 바로 위 같은 자리에 일 / 공부 전환이 있고, 누르면 공부로 간다", async ({ app: page }) => {
  const places = new Set<string>();
  for (const path of ["/", "/tasks", "/wiki", "/wiki/corporate-card", "/memos", "/alerts", "/settings"]) {
    await page.goto(server.origin + path);
    await expect(mode(page).getByRole("link", { name: "일", exact: true })).toHaveAttribute("aria-current", "true");
    const box = (await mode(page).boundingBox())!;
    places.add(`${box.x},${box.y}`);
  }
  expect([...places]).toHaveLength(1);
  // 접어도, 좁은 화면에서도 메뉴 안에 있고 넘치지 않는다
  const inMenu = async (name: string) => {
    const [box, aside] = [(await mode(page).boundingBox())!, (await page.locator("aside").first().boundingBox())!];
    expect(box.x >= aside.x && box.x + box.width <= aside.x + aside.width, name).toBe(true);
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/토글-${name}.png` });
    return box;
  };
  const fold = page.getByRole("button", { name: "메뉴 접기" });
  const [wide, button] = [await inMenu("펼침"), (await fold.boundingBox())!];
  expect(button.y - wide.y - wide.height).toBeGreaterThanOrEqual(0);
  expect(button.y - wide.y - wide.height).toBeLessThan(12);
  await fold.click();
  await inMenu("접힘");
  await page.getByRole("button", { name: "메뉴 펼치기" }).click();
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 820, height: 1180 });
  await inMenu("태블릿");
  await page.setViewportSize(PHONE);
  await expect(mode(page)).toHaveCount(1);
  expect((await mode(page).boundingBox())!.y).toBeLessThan(40);
  await page.setViewportSize(size);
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

test("드롭다운: 키보드로 열고 옮기고, Esc로 닫으면 초점이 버튼으로 돌아온다", async ({ app: page }) => {
  await page.goto(`${server.origin}/wiki`);
  await page.getByRole("button", { name: "문서 추가" }).click();
  const sheet = page.getByRole("dialog", { name: "위키에 문서 추가" });
  const button = sheet.getByRole("button", { name: /^자료 종류/ });
  const list = page.getByRole("listbox", { name: "자료 종류" });
  const options = list.getByRole("option");
  const focused = page.locator(":focus");
  const before = (await button.textContent())!;

  await button.focus();
  await page.keyboard.press("ArrowDown");
  const names = (await options.allTextContents()).map((n) => n.trim());
  expect(names.length).toBeGreaterThan(3);
  // 고른 것(지침)에서 시작한다
  await expect(focused).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(focused).toHaveText(names[0]);
  await page.keyboard.press("End");
  await expect(focused).toHaveText(names.at(-1)!);
  await page.keyboard.press("ArrowDown");
  await expect(focused).toHaveText(names[0]);
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(sheet).toBeVisible();
  expect(await button.textContent()).toBe(before);
});

test("시트: 키보드로 열고 안에서 고르고, Esc는 위에 뜬 것부터 닫는다", async ({ app: page }) => {
  await page.goto(`${server.origin}/wiki`);
  const open = page.getByRole("button", { name: "문서 추가" });
  const sheet = page.getByRole("dialog", { name: "위키에 문서 추가" });
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(sheet).toBeVisible();

  const type = sheet.getByRole("button", { name: /^자료 종류/ });
  await type.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("End");
  const last = (await page.getByRole("option").last().textContent())!.trim();
  await page.keyboard.press("Enter");
  await expect(type).toBeFocused();
  await expect(type).toContainText(last);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(sheet).toBeVisible();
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
  const tasks = menu(page).getByRole("link", { name: "업무", exact: true });
  const width = async () => (await tasks.boundingBox())!.width;
  expect(await width()).toBeGreaterThan(150);
  await page.keyboard.press("Control+\\");
  await expect.poll(width).toBeLessThan(60);
  await page.reload();
  await expect.poll(width).toBeLessThan(60);
  await page.getByRole("button", { name: "메뉴 펼치기" }).click();
  await expect.poll(width).toBeGreaterThan(150);
});

test("폰: 아래 탭으로 모든 화면에 가고, 빠른 메모는 시트로 뜬다", async ({ app: page }) => {
  await page.setViewportSize(PHONE);
  await page.goto(server.origin);
  // 첫 주소는 업무 화면이다
  await expect(page).toHaveURL(`${server.origin}/tasks`);
  await expect(menu(page).getByRole("link")).toHaveText(["업무", /^알림/, "위키", "메모", "설정"]);
  await expect(mode(page)).toBeVisible();
  for (const [name, path] of [["업무", "/tasks"], ["알림", "/alerts"], ["위키", "/wiki"], ["메모", "/memos"], ["설정", "/settings"]] as const) {
    await menu(page).getByRole("link", { name }).click();
    await expect(page).toHaveURL(server.origin + path);
    await expect(menu(page).getByRole("link", { name })).toHaveAttribute("aria-current", "page");
  }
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
