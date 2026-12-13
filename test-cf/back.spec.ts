import { expect, test as base, type Page } from "@playwright/test";
import { addVirtualAuthenticator } from "../e2e/passkey";
import { startServer, type Server } from "./server";

/** 닫기와 뒤로 가기: 들어온 곳으로 돌아가고, 폰의 뒤로 가기는 떠 있는 시트부터 닫는다. 주소로 바로 열었으면 윗단계로 */

let server: Server;
const test = base.extend<{ app: Page }>({
  app: async ({ page }, run) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/workspace", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, ...(response.ok() ? { json: { ...(await response.json()), now: "2026-10-30T09:41" } } : {}) });
    });
    await addVirtualAuthenticator(page);
    await page.goto(`${server.origin}/?invite=${server.invite()}`);
    await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "10월 30일 금요일" })).toBeVisible();
    await run(page);
    expect(errors).toEqual([]);
  },
});
test.beforeAll(async () => void (server = await startServer(8845, { seed: 1 })));
test.afterAll(() => server?.stop());

const at = (page: Page, path: string) => expect(page).toHaveURL(server.origin + path);
const title = (page: Page, name: string | RegExp) => expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
const main = (page: Page) => page.getByRole("main");
const tab = (page: Page, name: string) => page.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name, exact: true }).click();
const ITEM = /11월 신규 거래처 미팅 자료/;

for (const [name, device] of [
  ["PC", { viewport: { width: 1440, height: 900 } }],
  ["폰", { viewport: { width: 393, height: 759 }, hasTouch: true, isMobile: true }],
] as const)
  test.describe(name, () => {
    test.use(device);

    test("항목 상세: 닫으면 열었던 화면이고, 뒤로 가기가 헛돌지 않는다", async ({ app: page }) => {
      const panel = page.getByRole("dialog", { name: ITEM });
      await tab(page, "메모");
      await title(page, "메모");
      await tab(page, "오늘");
      await main(page).getByRole("link", { name: ITEM }).first().click();
      await expect(panel).toBeVisible();
      await panel.getByRole("button", { name: "닫기" }).click();
      await expect(panel).toHaveCount(0);
      await at(page, "/");
      await page.goBack();
      await title(page, "메모");

      // 뒤로 가기로도 닫힌다
      await page.goForward();
      await title(page, "10월 30일 금요일");
      await main(page).getByRole("link", { name: ITEM }).first().click();
      await expect(panel).toBeVisible();
      await page.goBack();
      await expect(panel).toHaveCount(0);
      await at(page, "/");

      // 주소로 바로 열었으면 그 화면만 남는다
      await page.goto(`${server.origin}/tasks?item=i1`);
      await panel.getByRole("button", { name: "닫기" }).click();
      await expect(panel).toHaveCount(0);
      await at(page, "/tasks");
    });

    test("항목 상세에서 연 질문은, 뒤로 버튼을 누르면 열려 있던 항목으로 돌아온다", async ({ app: page }) => {
      const panel = page.getByRole("dialog", { name: ITEM });
      await main(page).getByRole("link", { name: ITEM }).first().click();
      await panel.getByRole("link", { name: /단가표를 넣어도 돼/ }).click();
      await title(page, /단가표를 넣어도 돼/);
      await main(page).getByRole("link", { name: "오늘", exact: true }).click();
      await expect(panel).toBeVisible();
      await panel.getByRole("button", { name: "닫기" }).click();
      await expect(panel).toHaveCount(0);
      await at(page, "/");
    });

    test("질문 상세: 목록·위키에서 들어오면 그곳으로, 주소로 바로 열면 질문 기록으로", async ({ app: page }) => {
      await page.goto(`${server.origin}/wiki/corporate-card`);
      await main(page).getByRole("link", { name: /팀 회식 때 법인카드/ }).click();
      await title(page, /팀 회식 때 법인카드/);
      await main(page).getByRole("link", { name: "뒤로", exact: true }).click();
      await title(page, /법인카드 사용 규정/);

      await page.goto(`${server.origin}/questions/a2`);
      await main(page).getByRole("link", { name: "질문 기록", exact: true }).click();
      await at(page, "/questions");
      await main(page).getByRole("link", { name: /단가표를 넣어도 돼/ }).click();
      await main(page).getByRole("link", { name: "질문 기록", exact: true }).click();
      await at(page, "/questions");
    });
  });

test.describe("폰", () => {
  test.use({ viewport: { width: 393, height: 759 }, hasTouch: true, isMobile: true });

  test("위키 문서: 오늘에서 열면 오늘로, 다른 문서에서 열면 그 문서로, 바로 열면 위키로", async ({ app: page }) => {
    await main(page).getByRole("link", { name: /^주간 업무 보고 작성법/ }).first().click();
    await title(page, /주간 업무 보고 작성법/);
    await main(page).getByRole("link", { name: /보고는 결론부터/ }).first().click();
    await title(page, /보고는 결론부터/);
    await page.getByRole("link", { name: "뒤로", exact: true }).click();
    await title(page, /주간 업무 보고 작성법/);
    await main(page).getByRole("link", { name: "오늘", exact: true }).click();
    await title(page, "10월 30일 금요일");

    await page.goto(`${server.origin}/wiki/weekly-report`);
    await main(page).getByRole("link", { name: "위키", exact: true }).click();
    await at(page, "/wiki");
  });

  test("위키 검색에서 연 문서는, 뒤로 가면 찾던 말이 남아 있다", async ({ app: page }) => {
    await tab(page, "위키");
    await main(page).getByRole("searchbox", { name: "위키 검색" }).fill("법인카드");
    await main(page).getByRole("link", { name: /^법인카드 사용 규정/ }).first().click();
    await title(page, /법인카드 사용 규정/);
    await main(page).getByRole("link", { name: "위키", exact: true }).click();
    await title(page, "위키");
    await expect(main(page).getByRole("searchbox", { name: "위키 검색" })).toHaveValue("법인카드");
    await expect(main(page).getByRole("link", { name: "엑셀 작업 규칙" })).toHaveCount(0);
    await tab(page, "오늘");
    await title(page, "10월 30일 금요일");
    await tab(page, "위키");
    await expect(main(page).getByRole("searchbox", { name: "위키 검색" })).toHaveValue("");
  });

  test("떠 있는 시트와 드롭다운은 뒤로 가기로 하나씩 닫히고, 화면은 그대로다", async ({ app: page }) => {
    const dialogs = page.getByRole("dialog");
    await tab(page, "메모");
    await title(page, "메모");
    await tab(page, "위키");
    await title(page, "위키");
    await page.getByRole("button", { name: "빠른 메모" }).click();
    await expect(dialogs).toHaveCount(1);
    await page.goBack();
    await expect(dialogs).toHaveCount(0);
    await at(page, "/wiki");

    // 시트 안의 드롭다운부터
    await main(page).getByRole("link", { name: /^주의할 점/ }).click();
    await title(page, "주의할 점");
    await page.getByRole("button", { name: "추가", exact: true }).click();
    await page.getByRole("dialog", { name: "주의할 점 추가" }).getByRole("button", { name: /^태그/ }).click();
    await expect(dialogs).toHaveCount(2);
    await page.goBack();
    await expect(dialogs).toHaveCount(1);
    await page.goBack();
    await expect(dialogs).toHaveCount(0);
    await title(page, "주의할 점");

    // 버튼으로 닫은 시트는 방문 기록에 남지 않는다
    await page.getByRole("button", { name: "추가", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "취소" }).click();
    await expect(dialogs).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.goBack();
    await title(page, "위키");
    await page.goBack();
    await title(page, "메모");
  });

  test("드롭다운을 닫자마자 다시 열어도, 앞 것을 치우는 뒤로 가기에 새 것이 닫히지 않는다", async ({ app: page }) => {
    // 바쁜 기기에서는 뒤로 가기가 늦게 끝난다
    await page.addInitScript(() => {
      const back = window.history.back.bind(window.history);
      window.history.back = () => void setTimeout(back, 80);
    });
    await page.reload();
    await tab(page, "작업");
    await title(page, "작업");
    for (const wait of [0, 1, 3, 8, 20, 60]) {
      await page.getByRole("button", { name: /^보일 유형/ }).click();
      await expect(page.getByRole("listbox", { name: "보일 유형" })).toBeVisible();
      await page.waitForTimeout(100);
      await page.evaluate((ms) => {
        document.querySelector("dialog")!.close();
        const next = [...document.querySelectorAll<HTMLElement>("main button")].find((b) => b.textContent!.startsWith("보일 진행"))!;
        setTimeout(() => next.click(), ms);
      }, wait);
      await page.waitForTimeout(500);
      await expect(page.getByRole("listbox", { name: "보일 진행" }), `${wait}ms 뒤에 다시 열기`).toBeVisible();
      await page.goBack();
      await expect(page.getByRole("listbox")).toHaveCount(0);
      await at(page, "/tasks");
    }
    await page.goBack();
    await title(page, "10월 30일 금요일");
  });

  test("시트 안의 링크로 간 화면에서 뒤로 가면, 시트 없는 앞 화면이다", async ({ app: page }) => {
    await tab(page, "메모");
    await title(page, "메모");
    await page.getByRole("button", { name: "더보기" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "질문 기록" }).click();
    await title(page, "질문 기록");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goBack();
    await title(page, "메모");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.goBack();
    await title(page, "10월 30일 금요일");
  });

  test("항목 상세 안의 드롭다운은 뒤로 가기로 드롭다운만 닫히고, 새 항목을 만든 뒤 닫으면 작업이다", async ({ app: page }) => {
    await tab(page, "작업");
    await title(page, "작업");
    await page.getByRole("button", { name: "새 항목", exact: true }).first().click();
    await page.getByRole("dialog").getByLabel("제목").fill("뒤로 가기 시험");
    await page.getByRole("dialog").getByRole("button", { name: "만들기" }).click();
    const panel = page.getByRole("dialog", { name: "뒤로 가기 시험" });
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name: /^우선순위/ }).click();
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name: "닫기" }).click();
    await expect(panel).toHaveCount(0);
    await at(page, "/tasks");
    await page.waitForTimeout(300);
    await page.goBack();
    await title(page, "10월 30일 금요일");
  });
});

test.describe("공부와 함께 (폰)", () => {
  test.use({ viewport: { width: 393, height: 759 }, hasTouch: true, isMobile: true });

  test("일 / 공부를 오가도, 위키 문서와 항목의 뒤로는 들어온 곳이다", async ({ app: page }) => {
    const to = (name: string) => page.getByRole("group", { name: "일과 공부 전환" }).getByRole("link", { name }).click();
    for (let i = 0; i < 2; i++) {
      await to("공부");
      await at(page, "/study");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await to("일");
      await title(page, "10월 30일 금요일");
    }
    await main(page).getByRole("link", { name: ITEM }).first().click();
    const panel = page.getByRole("dialog", { name: ITEM });
    await panel.getByRole("button", { name: "닫기" }).click();
    await expect(panel).toHaveCount(0);
    await at(page, "/");
    await main(page).getByRole("link", { name: /^주간 업무 보고 작성법/ }).first().click();
    await main(page).getByRole("link", { name: "오늘", exact: true }).click();
    await title(page, "10월 30일 금요일");
    await at(page, "/");
  });

  test("시트가 떠 있는 동안 화면이 방문 기록에 적은 것은, 닫아도 남는다", async ({ app: page }) => {
    await tab(page, "작업");
    await title(page, "작업");
    await page.getByRole("button", { name: /^보일 유형/ }).click();
    await page.waitForTimeout(100);
    await page.evaluate(() => {
      window.history.replaceState({ ...window.history.state, kept: "고른 것" }, "");
      document.querySelector("dialog")!.close();
    });
    await expect.poll(() => page.evaluate(() => [window.history.state.layer ?? null, window.history.state.kept])).toEqual([null, "고른 것"]);
  });
});
