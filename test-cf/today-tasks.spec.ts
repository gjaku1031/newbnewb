import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { addVirtualAuthenticator } from "./passkey";
import type { Item } from "@/lib/types";
import { startServer, type Server } from "./server";

/** 업무(칸반·캘린더), 업무 창과 일정 창: 누르고 끌어서 바꾼 것이 저장된다 */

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
    await expect(page.getByRole("heading", { level: 1, name: "업무" })).toBeVisible();
    await run(page);
    expect(errors).toEqual([]);
  },
});
test.beforeAll(async () => {
  server = await startServer(8835, { seed: 1 });
});
test.afterAll(() => server?.stop());

const items = async (page: Page): Promise<Item[]> => (await (await page.request.get(`${server.origin}/api/workspace`)).json()).items;
const item = async (page: Page, key: string) => (await items(page)).find((i) => i.id === key || i.title === key)!;
async function saves(page: Page, act: () => Promise<unknown>, rpc = "saveItem") {
  const done = page.waitForResponse((r) => r.url().endsWith(`/api/rpc/${rpc}`));
  await act();
  expect((await done).status()).toBe(200);
}
const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
type Point = { x: number; y: number };
const middle = async (l: Locator): Promise<Point> => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const drag = async (page: Page, from: Point, to: Point) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 12, from.y + 6, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
};
const board = (page: Page) => page.getByRole("region", { name: "칸반" });
const calendar = (page: Page) => page.getByRole("region", { name: "캘린더" });
const cell = (page: Page, name: string) => board(page).getByRole("group", { name, exact: true });
const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);

test("칸반: 카드를 끌면 상태와 중요도가 함께 바뀌고 되돌릴 수 있다. 완료는 최근 7일만", async ({ app: page }) => {
  await page.setViewportSize({ width: 1440, height: 1400 });
  server.sql("update items set done_on = '2026-10-23' where id = 'i12'");
  await page.goto(`${server.origin}/tasks`);
  await expect(cell(page, "대기 중").getByRole("button", { name: /경쟁사 3곳/ })).toBeVisible();
  await shot(page, "t1-업무");
  // 10월 23일에 끝낸 것은 8일 전이라 빠진다
  await expect(board(page).getByText("온보딩 1주차 회고 작성")).toHaveCount(0);
  await expect(board(page).getByText("팀 주간 회의")).toHaveCount(0);

  const card = board(page).getByRole("button", { name: /경쟁사 3곳/ });
  await saves(page, async () => drag(page, await middle(card), await middle(cell(page, "진행 상"))));
  await expect(cell(page, "진행 상").getByRole("button", { name: /경쟁사 3곳/ })).toBeVisible();
  expect(await item(page, "i4")).toMatchObject({ status: "doing", priority: "high" });
  expect(page.url()).not.toContain("item=");
  await saves(page, () => page.getByRole("button", { name: "되돌리기", exact: true }).click());
  expect(await item(page, "i4")).toMatchObject({ status: "todo", priority: "mid" });

  // 별은 창을 열지 않고 바로 바뀌고, '별만 보기'에 나온다
  const face = board(page).getByRole("article").filter({ hasText: "경쟁사 3곳" });
  await saves(page, () => face.getByRole("button", { name: "즐겨찾기" }).click());
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // 끝낸 업무는 캘린더에서 숨길 수 있다 (칸반에는 남는다)
  const done = calendar(page).getByRole("button", { name: /회의실 예약/ });
  await expect(done.first()).toBeVisible();
  await calendar(page).getByRole("button", { name: "완료 숨기기" }).click();
  await expect(done).toHaveCount(0);
  await expect(board(page).getByRole("button", { name: /회의실 예약/ })).toBeVisible();
  await calendar(page).getByRole("button", { name: "완료 숨기기" }).click();
  await expect(done.first()).toBeVisible();
  await calendar(page).getByRole("button", { name: "별만 보기" }).click();
  await calendar(page).getByRole("button", { name: "다음 달" }).click();
  await expect(calendar(page).getByRole("button", { name: /즐겨찾기.*경쟁사 3곳/ })).toBeVisible();
  await expect(calendar(page).getByText("전사 타운홀")).toHaveCount(0);
  await saves(page, () => face.getByRole("button", { name: "즐겨찾기" }).click());
  await expect(calendar(page).getByText("경쟁사 3곳")).toHaveCount(0);
});

test("캘린더: 끌어서 옮기고, 끝을 끌어 늘리고, 모르는 날짜는 모르는 채로 두고, 빈 날에 새로 만든다", async ({ app: page }) => {
  // 화면이 다 들어와야 끄는 동안 저절로 스크롤되지 않는다
  await page.setViewportSize({ width: 1440, height: 2200 });
  await page.goto(`${server.origin}/tasks`);
  const day = (d: string) => page.locator(`[data-date="${d}"]`);
  const bar = (name: RegExp) => calendar(page).getByRole("button", { name });

  await saves(page, async () => drag(page, await middle(bar(/입사 OT/)), await middle(day("2026-10-13"))));
  expect((await item(page, "i21")).start).toBe("2026-10-13T09:00");
  expect(page.url()).not.toContain("item=");

  await bar(/입사 OT/).hover();
  const right = (await bar(/입사 OT/).boundingBox())!;
  await saves(page, async () => drag(page, { x: right.x + right.width - 3, y: right.y + right.height / 2 }, await middle(day("2026-10-15"))));
  const long = await item(page, "i21");
  expect([long.start!.slice(0, 10), long.end!.slice(0, 10)]).toEqual(["2026-10-13", "2026-10-15"]);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // 시작날을 모르는 업무은 끝날 하루에만 있고, 옮겨도 시작날은 모른다. 둘 다 모르면 나오지 않는다
  await calendar(page).getByRole("button", { name: "다음 달" }).click();
  await saves(page, async () => drag(page, await middle(bar(/출장비 정산 규정 확인/)), await middle(day("2026-11-17"))));
  expect(await item(page, "i11")).toMatchObject({ start: null, end: "2026-11-17T23:59" });
  await expect(calendar(page).getByText("사내 메신저 프로필")).toHaveCount(0);
  await expect(board(page).getByRole("article").filter({ hasText: "사내 메신저 프로필" })).toContainText("끝날 모름");

  await day("2026-11-24").click();
  const sheet = page.getByRole("dialog", { name: "새 업무" });
  await expect(sheet.getByLabel("시작날", { exact: true })).toHaveValue("2026-11-24");
  await expect(sheet.getByLabel("업무 내용")).toBeFocused();
  await page.keyboard.type("빈 날에 만든 일");
  const make = sheet.getByRole("button", { name: "만들기", exact: true });
  await expect(make).toBeDisabled();
  await sheet.getByLabel("끝날 (마감)").fill("2026-11-20");
  await expect(sheet.getByRole("alert")).toHaveText("끝날이 시작날보다 빨라요.");
  await expect(make).toBeDisabled();
  await sheet.getByLabel("끝날 (마감)").fill("2026-11-25");
  await saves(page, () => make.click());
  await expect(sheet).toHaveCount(0);
  await expect(bar(/빈 날에 만든 일/)).toBeVisible();
  expect(await item(page, "빈 날에 만든 일")).toMatchObject({ kind: "task", start: "2026-11-24T00:00", end: "2026-11-25T23:59", status: "todo", priority: "mid" });
});

test("일정: '일정만 보기'에서 빈 날을 누르면 일정 창이 열리고, 끝 시각이 빠르면 만들 수 없다", async ({ app: page }) => {
  await page.setViewportSize({ width: 1440, height: 1900 });
  await page.goto(`${server.origin}/tasks`);
  await calendar(page).getByRole("button", { name: "일정만 보기" }).click();
  await expect(calendar(page).getByText("신규 거래처 미팅 자료")).toHaveCount(0);
  await page.locator('[data-date="2026-10-08"]').click();
  const sheet = page.getByRole("dialog", { name: "새 일정" });
  await expect(sheet.getByLabel("날짜")).toHaveValue("2026-10-08");
  await sheet.getByLabel("일정 이름").fill("거래처 방문");
  await sheet.getByLabel("시작 시각").fill("14:00");
  await sheet.getByLabel("끝 시각").fill("13:00");
  await expect(sheet.getByRole("alert")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "만들기", exact: true })).toBeDisabled();
  await sheet.getByLabel("끝 시각").fill("15:30");
  await sheet.getByLabel("장소").fill("본사 1층");
  await saves(page, () => sheet.getByRole("button", { name: "만들기", exact: true }).click());
  const made = await item(page, "거래처 방문");
  expect(made).toMatchObject({ kind: "event", start: "2026-10-08T14:00", end: "2026-10-08T15:30", location: "본사 1층" });

  await calendar(page).getByRole("button", { name: /거래처 방문/ }).click();
  const open = page.getByRole("dialog", { name: "일정", exact: true });
  await expect(open.getByLabel("끝 시각")).toHaveValue("15:30");
  await shot(page, "t2-일정-창");
  await open.getByRole("button", { name: "지우기" }).click();
  await saves(page, () => open.getByRole("button", { name: "정말 지우기" }).click(), "deleteItem");
  await expect(open).toHaveCount(0);
  expect(await item(page, made.id)).toBeUndefined();
  await saves(page, () => page.getByRole("button", { name: "되돌리기", exact: true }).click());
  expect((await item(page, "거래처 방문")).start).toBe("2026-10-08T14:00");
});

test("업무 창: 저장을 눌러야 남고, 모름을 풀면 날짜가 돌아오고, 하위 항목을 모두 끝내면 리뷰가 된다", async ({ app: page }) => {
  await page.goto(`${server.origin}/tasks`);
  const card = board(page).getByRole("button", { name: /팀 회의록 정리 후 공유/ });
  await card.click();
  const win = page.getByRole("dialog", { name: "업무", exact: true });
  const id = new URL(page.url()).searchParams.get("item")!;
  await expect(win.getByLabel("업무 내용")).toHaveValue("팀 회의록 정리 후 공유");
  await win.getByLabel("업무 내용").fill("버릴 글");
  await win.getByRole("button", { name: "취소" }).click();
  await expect(win).toHaveCount(0);
  expect((await item(page, id)).title).toBe("팀 회의록 정리 후 공유");

  await card.click();
  await win.getByLabel("업무 내용").fill("회의록 공유");
  const unknown = win.getByRole("button", { name: "시작날 모름" });
  await unknown.click();
  await expect(win.getByLabel("시작날", { exact: true })).toHaveValue("");
  await unknown.click();
  await expect(win.getByLabel("시작날", { exact: true })).toHaveValue("2026-10-29");
  await win.getByRole("button", { name: "끝날 모름" }).click();
  await win.getByRole("button", { name: "하", exact: true }).click();
  await win.getByRole("button", { name: "스토리 포인트 기준" }).click();
  await expect(win.getByRole("note")).toContainText("반나절");
  await win.getByRole("button", { name: "3", exact: true }).click();
  await win.getByLabel("하위 항목 추가").fill("링크 걸기");
  await win.getByLabel("하위 항목 추가").press("Enter");
  await win.getByRole("checkbox", { name: "링크 걸기" }).click();
  await expect(win.getByRole("button", { name: "리뷰", exact: true })).toHaveAttribute("aria-pressed", "true");

  const detail = win.getByLabel("업무 상세");
  await detail.click();
  await detail.fill("");
  await page.keyboard.type("준비\n1. 가\n");
  await expect(detail).toHaveValue("준비\n1. 가\n2. ");
  await page.keyboard.press("Tab");
  await page.keyboard.type("나\n다");
  await expect(detail).toHaveValue("준비\n1. 가\n   a. 나\n   b. 다");
  await page.keyboard.press("Shift+Tab");
  await expect(detail).toHaveValue("준비\n1. 가\n   a. 나\n2. 다");
  await page.keyboard.press("Control+z");
  await expect(detail).toHaveValue("준비\n1. 가\n   a. 나\n   b. 다");
  await shot(page, "t3-업무-창");
  await saves(page, () => detail.press("Control+Enter"));
  await expect(win).toHaveCount(0);
  expect(await item(page, id)).toMatchObject({
    title: "회의록 공유",
    start: "2026-10-29T00:00",
    end: null,
    priority: "low",
    points: 3,
    status: "review",
    description: "준비\n1. 가\n   1. 나\n   2. 다",
    subItems: [{ title: "링크 걸기", done: true }],
  });

  await page.goto(`${server.origin}/tasks?item=${id}`);
  await expect(detail).toHaveValue("준비\n1. 가\n   a. 나\n   b. 다");
  await win.getByRole("button", { name: "지우기" }).click();
  await saves(page, () => win.getByRole("button", { name: "정말 지우기" }).click(), "deleteItem");
  await expect(win).toHaveCount(0);
  expect(await item(page, id)).toBeUndefined();
});

test("업무 창: 뒤로 가면 닫히고 앞으로 가면 다시 열린다", async ({ app: page }) => {
  await page.goto(`${server.origin}/tasks`);
  await board(page).getByRole("button", { name: /정보보안 온라인 교육/ }).click();
  const win = page.getByRole("dialog", { name: "업무", exact: true });
  await expect(win).toBeVisible();
  await page.goBack();
  await expect(win).toHaveCount(0);
  await page.goForward();
  await expect(win).toBeVisible();
});

/** 끝낸 지 오래된 업무를 한 달에 하나씩 넣는다 (2026년 9월부터 거꾸로) */
const addPast = (count: number) => {
  const rows = Array.from({ length: count }, (_, k) => {
    const day = new Date(Date.UTC(2026, 8 - k, 15)).toISOString().slice(0, 10);
    return `('past${k + 1}', '지난 일 ${k + 1}번', 'task', 'done', 'mid', 1, '${day}', '${day}')`;
  });
  server.sql(`insert or replace into items (id, title, kind, status, priority, all_day, done_on, created_on) values ${rows.join(", ")}`);
};

test("지난 업무: 완료 칸에서 빠진 것을 달별로 나눠 보고, 제목으로 찾아 열고, 다시 꺼낸다", async ({ app: page }) => {
  await page.setViewportSize({ width: 1440, height: 2000 });
  addPast(10);
  await page.goto(`${server.origin}/tasks`);
  const past = board(page).getByRole("region", { name: "지난 업무" });
  await expect(cell(page, "완료 중").getByText("지난 일 1번")).toHaveCount(0);
  await expect(past).toHaveCount(0);
  const toggle = board(page).getByRole("button", { name: /^지난 업무 \d+개$/ });
  const total = Number((await toggle.textContent())!.match(/\d+/)![0]);
  expect(total).toBe((await items(page)).filter((i) => i.kind === "task" && i.status === "done" && i.doneOn! < "2026-10-24").length);
  await toggle.click();
  await expect(past.getByRole("listitem")).toHaveCount(8);
  await expect(past.getByRole("heading", { name: "2026년 9월" })).toBeVisible();
  // 화면 전체를 찍는 순간 창 폭이 잠깐 바뀌어 펼친 것이 접히기도 해서, 보이는 만큼만 찍는다
  await page.screenshot({ path: `${SHOTS}/t6-지난-업무.png` });
  await past.getByRole("button", { name: "다음 쪽" }).click();
  await expect(past.getByRole("listitem")).toHaveCount(total - 8);
  await expect(past.getByText("지난 일 10번")).toBeVisible();

  const search = past.getByRole("searchbox", { name: "지난 업무 찾기" });
  await search.fill("없는 글");
  await expect(past.getByText("찾는 업무가 없어요")).toBeVisible();
  await search.fill("지난일 10");
  await expect(past.getByRole("listitem")).toHaveCount(1);
  await past.getByRole("button", { name: /지난 일 10번/ }).click();
  const win = page.getByRole("dialog", { name: "업무", exact: true });
  await expect(win.getByLabel("업무 내용")).toHaveValue("지난 일 10번");
  await win.getByRole("button", { name: "취소" }).click();
  await expect(win).toHaveCount(0);
  // 창을 닫아도 찾던 자리가 그대로다
  await expect(search).toHaveValue("지난일 10");

  await past.getByRole("button", { name: /지난 일 10번/ }).click();
  await win.getByRole("button", { name: "진행", exact: true }).click();
  await saves(page, () => win.getByRole("button", { name: "저장", exact: true }).click());
  await expect(cell(page, "진행 중").getByRole("button", { name: "지난 일 10번" })).toBeVisible();
  await expect(toggle).toHaveText(`지난 업무 ${total - 1}개`);
  expect((await item(page, "past10")).doneOn).toBeUndefined();
});

test.describe("폰", () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  test("작은 달력에서 날을 고르면 그날 목록이 나오고, 길게 눌러 다른 날로 옮긴다", async ({ app: page }) => {
    await page.goto(`${server.origin}/tasks`);
    await noSideways(page);
    await board(page).getByRole("button", { name: /^완료 / }).tap();
    await expect(board(page).getByText("회의실 예약")).toBeVisible();
    await shot(page, "t4-폰-업무");
    addPast(3);
    await page.reload();
    const more = board(page).getByRole("button", { name: /^지난 업무 / });
    await expect(more).toHaveCount(0);
    await board(page).getByRole("button", { name: /^완료 / }).tap();
    await more.tap();
    await expect(board(page).getByRole("region", { name: "지난 업무" }).getByText("지난 일 3번")).toBeVisible();
    await noSideways(page);
    await shot(page, "t7-폰-지난-업무");
    await page.locator('[data-date="2026-10-26"]').tap();
    await expect(page.getByText("10월 26일 월요일")).toBeVisible();
    const chip = page.getByRole("button", { name: /팀 주간 회의/ });
    const id = (await items(page)).find((i) => i.title === "팀 주간 회의" && i.start!.startsWith("2026-10-26"))!.id;

    await page.locator('[data-date="2026-10-12"]').evaluate((el) => el.scrollIntoView({ block: "start" }));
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

  test("업무 창과 일정 창이 옆으로 넘치지 않고, 날짜 칸이 다 보인다", async ({ app: page }) => {
    for (const [id, name, labels] of [
      ["i1", "업무", ["시작날", "끝날 (마감)"]],
      ["i26", "일정", ["시작 시각", "끝 시각"]],
    ] as const) {
      await page.goto(`${server.origin}/tasks?item=${id}`);
      const win = page.getByRole("dialog", { name, exact: true });
      await expect(win).toBeVisible();
      expect(await win.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      for (const label of labels) {
        const box = (await win.getByLabel(label, { exact: true }).boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
      }
      await page.screenshot({ path: `${SHOTS}/t5-폰-${name}-창.png` });
      await win.getByRole("button", { name: "취소" }).click();
      await expect(win).toHaveCount(0);
      expect(page.url()).not.toContain("item=");
    }
  });
});
