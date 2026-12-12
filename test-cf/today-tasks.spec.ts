import { expect, test as base, type Page } from "@playwright/test";
import { addVirtualAuthenticator } from "../e2e/passkey";
import type { Item } from "@/lib/types";
import { startServer, type Server } from "./server";

/** 오늘 화면, 작업(달력·표·거르기), 항목 상세: 누르고 끌어서 바꾼 것이 저장된다 */

const PHONE = { width: 393, height: 759 };
/** 목데이터의 오늘. 서버 시각만 바꿔 준다 */
const NOW = "2026-10-30T09:41";
let server: Server;
const test = base.extend<{ app: Page }>({
  app: async ({ page }, run) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !(m.location().url.endsWith("/api/auth/me") && m.text().includes("401")) && errors.push(`${m.text()} ${m.location().url}`));
    await page.route("**/api/workspace", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, ...(response.ok() ? { json: { ...(await response.json()), now: NOW } } : {}) });
    });
    await addVirtualAuthenticator(page);
    await page.goto(`${server.origin}/?invite=${server.invite()}`);
    await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "10월 30일 금요일" })).toBeVisible();
    await run(page);
    expect(errors).toEqual([]);
  },
});
test.beforeAll(async () => {
  server = await startServer(8835, { seed: 1 });
  // 목데이터에는 주의할 점과 위키·태그의 연결이 없다
  server.sql("insert into caution_tags (caution_id, tag_id, sort) values ('c1', 'report', 0)");
});
test.afterAll(() => server?.stop());

const items = async (page: Page): Promise<Item[]> => (await (await page.request.get(`${server.origin}/api/workspace`)).json()).items;
const item = async (page: Page, key: string) => (await items(page)).find((i) => i.id === key || i.title === key)!;
async function saves(page: Page, act: () => Promise<unknown>, rpc = "saveItem") {
  const done = page.waitForResponse((r) => r.url().endsWith(`/api/rpc/${rpc}`));
  await act();
  expect((await done).status()).toBe(200);
}
const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);

test("오늘: 단순 작업의 동그라미를 누르면 완료되어 그어진 채 남고, 되돌리면 전 상태로 돌아간다", async ({ app: page }) => {
  const title = "주간 업무 보고 제출";
  const before = (await item(page, title)).status;
  const circle = page.getByRole("checkbox", { name: `${title} 완료` });
  await expect(page.getByText("3개 남음")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: title }).getByText("주의 1")).toBeVisible();
  // 하위 항목이 있는 작업은 여기서 끝낼 수 없다
  await expect(page.getByRole("checkbox", { name: /신규 거래처 미팅 자료/ })).toHaveCount(0);

  await saves(page, () => circle.click());
  await expect(circle).toBeChecked();
  await expect(page.getByText("2개 남음")).toBeVisible();
  expect((await item(page, title)).status).toBe("done");

  await saves(page, () => page.getByRole("button", { name: "되돌리기", exact: true }).click());
  await expect(circle).not.toBeChecked();
  expect((await item(page, title)).status).toBe(before);

  await saves(page, () => circle.click());
  await saves(page, () => circle.click());
  expect((await item(page, title)).status).toBe(before);
});

test("달력: 끌어서 옮기고, 끝을 끌어 늘리고, 미배치를 오가고, 빈 날에 새로 만든다", async ({ app: page }) => {
  await page.setViewportSize({ width: 1440, height: 1200 });
  await page.goto(`${server.origin}/tasks`);
  const day = (d: string) => page.locator(`[data-date="${d}"]`);
  const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 12, from.y + 6, { steps: 3 });
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.mouse.up();
  };
  const middle = async (l: ReturnType<typeof day>) => {
    const b = (await l.boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };

  const chip = page.getByRole("button", { name: /입사 OT/ });
  await saves(page, async () => drag(await middle(chip), await middle(day("2026-10-13"))));
  expect((await item(page, "i21")).start).toBe("2026-10-13T09:00");
  expect(page.url()).not.toContain("item=");

  await chip.hover();
  const right = (await chip.boundingBox())!;
  await saves(page, async () => drag({ x: right.x + right.width - 3, y: right.y + right.height / 2 }, await middle(day("2026-10-15"))));
  const long = await item(page, "i21");
  expect([long.start!.slice(0, 10), long.end!.slice(0, 10)]).toEqual(["2026-10-13", "2026-10-15"]);

  const tray = page.getByRole("button", { name: /출장비 정산 규정 확인/ });
  await saves(page, async () => drag(await middle(tray), await middle(day("2026-10-08"))));
  expect((await item(page, "출장비 정산 규정 확인")).start).toBe("2026-10-08T00:00");
  await saves(page, async () => drag(await middle(tray), await middle(page.getByText(/^미배치 \d/))));
  expect((await item(page, "출장비 정산 규정 확인")).start).toBeUndefined();

  await day("2026-10-06").dblclick();
  const sheet = page.getByRole("dialog", { name: "새 항목" });
  await expect(sheet.getByLabel("날짜")).toHaveValue("2026-10-06");
  await expect(sheet.getByLabel("제목")).toBeFocused();
  await page.keyboard.type("빈 날에 만든 일");
  await saves(page, () => page.keyboard.press("Enter"));
  await expect(page.getByRole("dialog", { name: "빈 날에 만든 일" })).toBeVisible();
});

test("거르기: 유형·진행·태그를 고르고 완료를 숨기고, 태그를 만들고 지운다", async ({ app: page }) => {
  await page.goto(`${server.origin}/tasks`);
  await page.getByRole("button", { name: "데이터베이스" }).click();
  const rows = page.locator("tbody tr");
  const all = await rows.count();
  const done = rows.filter({ hasText: "온보딩 1주차 회고 작성" });
  await expect(done).toHaveCount(1);
  await page.getByRole("button", { name: "완료 숨기기" }).click();
  await expect(done).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^보일 진행/ })).toContainText("3/4");
  await page.getByRole("button", { name: "완료 숨기기" }).click();
  await expect(rows).toHaveCount(all);

  await page.getByRole("button", { name: /^보일 유형/ }).click();
  await page.getByRole("option", { name: "일정" }).click();
  await page.keyboard.press("Escape");
  await expect(rows.filter({ hasText: "팀 주간 회의" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^보일 유형/ })).toContainText("2/3");

  await page.getByRole("button", { name: /^보일 태그/ }).click();
  await page.getByLabel("태그 이름").fill("새로 만든 태그");
  await saves(page, () => page.getByLabel("태그 이름").press("Enter"), "addTag");
  await expect(page.getByRole("option", { name: "새로 만든 태그" })).toHaveAttribute("aria-selected", "true");
  await saves(page, () => page.getByRole("button", { name: "새로 만든 태그 태그 삭제" }).click(), "removeTag");
  await expect(page.getByRole("option", { name: "새로 만든 태그" })).toHaveCount(0);
});

test("항목 상세: 칸마다 바로 고치고, Esc는 고치기만 그만두고, 뒤로 가면 닫히고, 두 번 눌러 지운다", async ({ app: page }) => {
  await page.goto(`${server.origin}/tasks`);
  await page.getByRole("button", { name: /팀 회의록 정리 후 공유/ }).click();
  const panel = page.getByRole("dialog");
  const id = new URL(page.url()).searchParams.get("item")!;
  const title = panel.getByLabel("제목", { exact: true });

  await title.fill("버릴 글");
  await title.press("Escape");
  await expect(title).toHaveValue("팀 회의록 정리 후 공유");
  await expect(panel).toBeVisible();
  await title.fill("회의록 공유");
  await saves(page, () => title.press("Enter"));
  await panel.getByLabel("장소").fill("3층");
  await saves(page, () => panel.getByLabel("장소").blur());
  await panel.getByRole("button", { name: /^진행/ }).click();
  await saves(page, () => page.getByRole("option", { name: "알아오는 중" }).click());
  await panel.getByLabel("기다리는 것").fill("팀장님 답");
  await saves(page, () => panel.getByLabel("기다리는 것").press("Enter"));
  await expect(panel.locator("section").filter({ hasText: "알아오는 중" })).toContainText("팀장님 답");
  await panel.getByLabel("하위 항목 추가").fill("링크 걸기");
  await saves(page, () => panel.getByLabel("하위 항목 추가").press("Enter"));
  await saves(page, () => panel.getByRole("checkbox", { name: "링크 걸기" }).click());
  await panel.getByLabel("내용", { exact: true }).fill("첫 줄\n둘째 줄");
  await saves(page, () => panel.getByLabel("내용", { exact: true }).press("Control+Enter"));
  expect(await item(page, id)).toMatchObject({
    title: "회의록 공유",
    location: "3층",
    // 하위 항목을 모두 끝내면 완료가 된다
    status: "done",
    waitingFor: "팀장님 답",
    description: "첫 줄\n둘째 줄",
    subItems: [{ title: "링크 걸기", done: true }],
  });

  await page.goBack();
  await expect(panel).toHaveCount(0);
  await page.goForward();
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "삭제", exact: true }).click();
  await saves(page, () => panel.getByRole("button", { name: "정말 삭제" }).click(), "deleteItem");
  await expect(panel).toHaveCount(0);
  expect(await item(page, id)).toBeUndefined();
});

test.describe("폰", () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  test("작은 달력에서 날을 고르면 그날 목록이 나오고, 길게 눌러 다른 날로 옮긴다", async ({ app: page }) => {
    await page.goto(`${server.origin}/tasks`);
    await noSideways(page);
    await page.locator('[data-date="2026-10-26"]').tap();
    await expect(page.getByText("10월 26일 월요일")).toBeVisible();
    const chip = page.getByRole("button", { name: /팀 주간 회의/ });
    const id = (await items(page)).find((i) => i.title === "팀 주간 회의" && i.start!.startsWith("2026-10-26"))!.id;

    await page.locator('[data-date="2026-10-18"]').scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, 430));
    const from = (await chip.boundingBox())!;
    const to = (await page.locator('[data-date="2026-10-28"]').boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const [x, y, tx, ty] = [from.x + 60, from.y + 20, to.x + to.width / 2, to.y + to.height / 2];
    await saves(page, async () => {
      await touch("touchStart", x, y);
      await page.waitForTimeout(400);
      for (let s = 1; s <= 10; s++) await touch("touchMove", x + ((tx - x) * s) / 10, y + ((ty - y) * s) / 10);
      await page.waitForTimeout(100);
      await touch("touchEnd");
    });
    expect((await item(page, id)).start).toBe("2026-10-28T10:00");
    await expect(page.getByText("10월 28일 수요일")).toBeVisible();
  });

  test("항목 상세가 화면을 덮고, 제목과 날짜 칸이 다 보인다", async ({ app: page }) => {
    await page.goto(`${server.origin}/tasks?item=i1`);
    const panel = page.getByRole("dialog");
    await expect(panel).toBeVisible();
    await expect.poll(async () => (await panel.getByLabel("제목", { exact: true }).boundingBox())!.height).toBeGreaterThan(40);
    const sideways = await panel.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(sideways).toBe(0);
    for (const label of ["시작 날짜", "시작 시간", "끝 날짜", "끝 시간"]) {
      const box = (await panel.getByLabel(label).boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
    }
    await panel.getByRole("button", { name: "닫기" }).click();
    await expect(panel).toHaveCount(0);
    expect(page.url()).not.toContain("item=");
  });
});
