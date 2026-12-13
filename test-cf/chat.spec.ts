import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import type { Role } from "@/lib/role";
import { addVirtualAuthenticator } from "../e2e/passkey";
import { fakeAnthropic } from "./fake/anthropic";
import { seedBooks } from "./fake/books";
import { startServer, type Server } from "./server";

/** 말풍선 챗봇 화면 — 가짜 Claude 서버로 */

const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
const { defaultBrowserType: _a, ...phone } = devices["iPhone 15"];
const { defaultBrowserType: _b, ...pad } = devices["iPad Pro 11 landscape"];
void [_a, _b];
const ANSWER = "점심 메뉴라면 **김치찌개**가 무난해요.\n\n- 빨리 나와요\n- 대개 만 원 안쪽이에요\n\n1. 식당을 고르고\n2. 12시 전에 가세요\n\n```\n<img src=x onerror=\"window.hacked=1\">\n```\n<b>굵게 아님</b>";

let server: Server;
let claude: Awaited<ReturnType<typeof fakeAnthropic>>;
test.beforeAll(async () => {
  claude = await fakeAnthropic();
  server = await startServer(8871, { seed: 1, args: claude.vars() });
  seedBooks(server);
  const questions = [1, 2, 3].map((no) => ({
    id: `24-01-0${no}`, subject: 1, chapter: 1, freq: 4, rate: 70, stem: `${no}번 과일 문제로 옳은 것은?`, box: null, choices: [`오답 가${no}`, `오답 나${no}`, `정답 다${no}`, `오답 라${no}`, `오답 마${no}`], answer: 2,
    explanation: "풀이의 첫 줄\n① 첫째\n② 둘째\n④ 넷째\n⑤ 다섯째", detail: null, notices: [],
  }));
  const input = join(server.state, "app.json");
  writeFileSync(input, JSON.stringify({ subjects: [{ id: 1, period: 1, title: "과일학" }], chapters: [{ subject: 1, no: 1, title: "사과" }], questions, notes: {} }));
  execFileSync("node", ["tools/study/build-sql.mjs", input, server.state]);
  execFileSync("npx", ["wrangler", "d1", "execute", "newb", "--local", "--persist-to", server.state, "--file", join(server.state, "study.sql")], { env: { ...process.env, CI: "1" } });
});
test.afterAll(() => {
  server?.stop();
  claude?.stop();
});
test.beforeEach(() => {
  claude.set({ answer: ANSWER });
  claude.calls.length = 0;
  server.sql("delete from scheduled_runs; delete from study_states; delete from study_attempts; delete from study_sessions");
});

async function signIn(page: Page, role: Role, path = "/") {
  await addVirtualAuthenticator(page);
  await page.goto(`${server.origin}${path}?invite=${server.invite(role)}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expect(button(page)).toBeVisible();
}
const button = (page: Page) => page.getByRole("button", { name: "Claude에게 묻기" });
const panel = (page: Page) => page.getByRole("dialog", { name: "Claude에게 묻기" });
const field = (page: Page) => panel(page).getByRole("textbox", { name: "질문" });
const send = (page: Page) => panel(page).getByRole("button", { name: "보내기" });
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/챗봇-${name}.png` });
async function ask(page: Page, text: string) {
  await field(page).fill(text);
  await send(page).click();
}
/** 둘이 겹치지 않고, a가 화면 안에 있다 */
async function apart(page: Page, a: Locator, b: Locator) {
  const [x, y] = [(await a.boundingBox())!, (await b.boundingBox())!];
  expect(x.x + x.width <= y.x || y.x + y.width <= x.x || x.y + x.height <= y.y || y.y + y.height <= x.y, JSON.stringify([x, y])).toBe(true);
  const view = page.viewportSize()!;
  expect(x.x >= 0 && x.y >= 0 && x.x + x.width <= view.width && x.y + x.height <= view.height, JSON.stringify(x)).toBe(true);
}

test("PC: 묻고 답을 받고, HTML은 실행되지 않고, 닫았다 열거나 새로 고쳐도 남고, 휴지통으로 지운다", async ({ page }) => {
  await signIn(page, "owner");
  await apart(page, button(page), page.getByRole("button", { name: "빠른 메모" }));
  await button(page).click();
  await expect(field(page)).toBeFocused();
  await shot(page, "PC-처음");
  await field(page).fill("점심 뭐 먹지?");
  await page.keyboard.press("Enter");
  await expect(panel(page).getByText("김치찌개")).toBeVisible();
  await expect(panel(page).getByText("<b>굵게 아님</b>")).toBeVisible();
  await expect(panel(page).locator("img, b")).toHaveCount(0);
  expect(await page.evaluate(() => (window as { hacked?: number }).hacked)).toBeUndefined();
  await shot(page, "PC-밝은");
  await page.emulateMedia({ colorScheme: "dark" });
  await shot(page, "PC-어두운");
  await page.emulateMedia({ colorScheme: "light" });

  await ask(page, "또 하나만");
  await expect(panel(page).getByText("김치찌개")).toHaveCount(2);
  expect(claude.calls[1].body.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);

  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  await page.reload();
  await button(page).click();
  await expect(panel(page).getByText("점심 뭐 먹지?")).toBeVisible();
  const kept = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("newb.chat")));
  expect(await kept()).toEqual(["newb.chat.owner"]);
  await panel(page).getByRole("button", { name: "대화 지우기" }).click();
  await expect(panel(page).getByText("점심 뭐 먹지?")).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "대화 지우기" })).toHaveCount(0);
  expect(await kept()).toEqual([]);
  await page.reload();
  await button(page).click();
  await expect(panel(page).getByText("무엇이든 물어보세요")).toBeVisible();
});

test("받는 중에 지우거나 다른 탭에서 지워도 대화가 되살아나지 않는다", async ({ page, context }) => {
  await signIn(page, "owner");
  await button(page).click();
  claude.set({ answer: "가나다라".repeat(300), every: 20 });
  await ask(page, "지울 질문");
  await expect(panel(page).getByText(/가나다라/)).toBeVisible();
  await panel(page).getByRole("button", { name: "대화 지우기" }).click();
  await expect.poll(() => claude.calls[0].closedEarly).toBe(true);
  await expect(panel(page).getByText("무엇이든 물어보세요")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("newb.chat.owner"))).toBeNull();

  claude.set({ answer: "짧은 답" });
  await ask(page, "둘째 질문");
  await expect(panel(page).getByText("짧은 답")).toBeVisible();
  const other = await context.newPage();
  await other.goto(server.origin);
  await button(other).click();
  await panel(other).getByRole("button", { name: "대화 지우기" }).click();
  await expect(panel(page).getByText("짧은 답")).toHaveCount(0);
  await ask(page, "셋째 질문");
  await expect(panel(page).getByText("짧은 답")).toBeVisible();
  expect(claude.calls.at(-1)!.body.messages).toHaveLength(1);
  expect(await page.evaluate(() => localStorage.getItem("newb.chat.owner"))).not.toContain("둘째 질문");
});

test("책을 찾는 동안 그렇다고 보이고, 멈출 수 있고, 책 글은 기기에 남지 않는다", async ({ page }) => {
  await signIn(page, "study", "/study");
  await button(page).click();
  const looks = [[{ name: "find_in_books", input: { words: "발효" } }], [{ name: "read_book_pages", input: { id: 1008 } }]];
  claude.set({ answer: "반죽을 부풀리는 일이에요. (지어낸 빵 책 10쪽)", looks, every: 60, tokens: [2_000, 200, 0] });
  const bodies: string[] = [];
  page.on("response", async (r) => void (r.url().endsWith("/api/chat") && bodies.push(await r.text().catch(() => ""))));
  await ask(page, "발효가 뭐야?");
  await expect(panel(page).getByText("책을 찾아보는 중")).toBeVisible();
  await shot(page, "PC-책-찾는-중");
  await expect(panel(page).getByText("지어낸 빵 책 10쪽")).toBeVisible();
  await expect(panel(page).getByText("책을 찾아보는 중")).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "보내기" })).toBeVisible();
  await shot(page, "PC-책-답");
  expect(claude.calls).toHaveLength(3);
  expect(JSON.stringify(claude.calls[2].body.messages)).toContain("따뜻한 곳");
  // 처음 보낸 2,000에 세 번 쓴 것만 더한다. 이어 묻느라 다시 보낸 것은 세지 않는다
  await expect(panel(page).locator(".chat-used")).toHaveText("2,600 토큰");
  for (const text of [...bodies, (await page.evaluate(() => JSON.stringify(localStorage)))!]) expect(text).not.toMatch(/따뜻한 곳|find_in_books.*가스/);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("find_in_books");

  // 다음 질문에는 묻고 답한 글만 간다
  claude.set({ answer: "네." });
  await ask(page, "고마워");
  await expect(panel(page).getByText("네.", { exact: true })).toBeVisible();
  expect(claude.calls.at(-1)!.body.messages).toHaveLength(3);
  expect(JSON.stringify(claude.calls.at(-1)!.body.messages)).not.toContain("tool_");

  claude.set({ answer: "안 올 답", say: "먼저 찾아볼게요.", looks: [looks[0], looks[0], looks[0]], every: 150 });
  await ask(page, "하나 더");
  await expect(panel(page).getByText("책을 찾아보는 중")).toBeVisible();
  const before = claude.calls.length;
  await panel(page).getByRole("button", { name: "멈추기" }).click();
  await expect(panel(page).getByText("여기서 멈췄어요.")).toBeVisible();
  await expect(panel(page).getByText("책을 찾아보는 중")).toHaveCount(0);
  await page.waitForTimeout(1_000);
  expect(claude.calls.length).toBe(before);

  // 끝없이 찾으려 하면 그만둔다
  claude.set({ answer: "안 올 답", looks: Array(9).fill(looks[0]) });
  await ask(page, "끝없이");
  await expect(panel(page).getByRole("alert")).toContainText("책을 찾다가 답을 마치지 못했어요");
});

test("PC: 쓰던 빠른 메모를 가리거나 닫지 않는다", async ({ page }) => {
  await signIn(page, "owner");
  await page.getByRole("button", { name: "빠른 메모" }).click();
  const memo = page.getByRole("dialog", { name: "빠른 메모" });
  await memo.getByRole("textbox").fill("쓰던 메모");
  await button(page).click();
  await apart(page, panel(page), memo);
  await shot(page, "PC-빠른메모와-함께");
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(memo.getByRole("textbox")).toHaveValue("쓰던 메모");
});

test("멈추기, 다른 화면으로 가도 이어지는 답, 오류와 다시 묻기", async ({ page }) => {
  await signIn(page, "owner");
  await button(page).click();
  claude.set({ answer: "가나다라".repeat(500), every: 30 });
  await ask(page, "길게 써 줘");
  await expect(panel(page).getByText(/가나다라가나다라/)).toBeVisible();
  await page.getByRole("group", { name: "일과 공부 전환" }).getByRole("link", { name: "공부" }).click();
  await expect(page).toHaveURL(/\/study$/);
  await expect(panel(page).getByRole("button", { name: "멈추기" })).toBeVisible();
  await panel(page).getByRole("button", { name: "멈추기" }).click();
  await expect(panel(page).getByText("여기서 멈췄어요.")).toBeVisible();
  await expect.poll(() => claude.calls[0].closedEarly).toBe(true);

  claude.set({ status: 402, type: "billing_error" });
  await ask(page, "하나 더");
  await expect(panel(page).getByRole("alert")).toContainText("크레딧을 다 썼어요");
  await shot(page, "PC-크레딧");
  claude.set({ answer: "이제 돼요." });
  await panel(page).getByRole("button", { name: "다시 묻기" }).click();
  await expect(panel(page).getByText("이제 돼요.")).toBeVisible();
  await expect(panel(page).getByRole("alert")).toHaveCount(0);

  claude.set({ answer: "", stop: "refusal" });
  await ask(page, "거절될 질문");
  await expect(panel(page).getByRole("alert")).toContainText("답하지 않았어요");
  claude.set({ breakAfter: "쓰다가" });
  await ask(page, "끊길 질문");
  await expect(panel(page).getByText("답을 받다가 연결이 끊겼어요.")).toBeVisible();
  await page.context().setOffline(true);
  await ask(page, "인터넷 없이");
  await expect(panel(page).getByRole("alert").last()).toContainText("인터넷에 연결되지 않았어요");
  await page.context().setOffline(false);
});

test("한글을 조합하는 중의 Enter는 보내지 않는다", async ({ page }) => {
  await signIn(page, "owner");
  await button(page).click();
  await field(page).fill("안녕");
  await field(page).dispatchEvent("keydown", { key: "Enter", isComposing: true, bubbles: true });
  await expect(field(page)).toHaveValue("안녕");
  expect(claude.calls).toHaveLength(0);
});

test.describe("폰", () => {
  test.use(phone);
  test("newb: 시트로 열리고, 메모 버튼·아래 탭과 겹치지 않고, 뒤로 가기로 닫힌다", async ({ page }) => {
    await signIn(page, "owner");
    await apart(page, button(page), page.getByRole("button", { name: "빠른 메모" }));
    await apart(page, button(page), page.getByRole("navigation", { name: "메뉴" }).last());
    await shot(page, "폰-버튼");
    await button(page).click();
    await expect(field(page)).toBeFocused();
    await ask(page, "점심 뭐 먹지?");
    await expect(panel(page).getByText("김치찌개")).toBeVisible();
    await shot(page, "폰-밝은");
    // 바로 지우는 휴지통은 닫기와 떨어져 있다
    const trash = (await panel(page).getByRole("button", { name: "대화 지우기" }).boundingBox())!;
    const close = (await panel(page).getByRole("button", { name: "닫기" }).boundingBox())!;
    expect(close.x - trash.x - trash.width).toBeGreaterThan(80);
    await page.emulateMedia({ colorScheme: "dark" });
    await shot(page, "폰-어두운");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // 자판이 올라온 높이만큼 시트도 올라온다
    await page.evaluate(() => document.documentElement.style.setProperty("--kb", "300px"));
    const sheet = (await panel(page).boundingBox())!;
    expect(Math.round(sheet.y + sheet.height)).toBeLessThanOrEqual(page.viewportSize()!.height - 300);
    expect(sheet.y).toBeGreaterThanOrEqual(0);
    await page.goBack();
    await expect(panel(page)).toHaveCount(0);
    await expect(button(page)).toBeVisible();
  });
});

test.describe("폰: 쌓인 대화의 양", () => {
  test.use(phone);
  test("3만을 넘으면 주황, 5만을 넘으면 빨강, 10만을 넘으면 오래된 것을 빼고 알린다", async ({ page }) => {
    await signIn(page, "study", "/study");
    await button(page).click();
    const used = panel(page).locator(".chat-used");
    await expect(used).toHaveCount(0);
    const turn = async (text: string, input: number) => {
      claude.set({ answer: `${text}의 답`, tokens: [input, 300, 100] });
      await ask(page, text);
      await expect(panel(page).getByText(`${text}의 답`)).toBeVisible();
    };
    for (const [text, input, shown, level, name] of [
      ["하나", 1_034, "1,234 토큰", null, "보통"],
      ["둘", 29_800, "3만 토큰", null, null],
      ["셋", 32_000, "3.2만 토큰", "orange", "주황"],
      ["넷", 49_800, "5만 토큰", "orange", null],
      ["다섯", 61_000, "6.1만 토큰", "red", "빨강"],
    ] as const) {
      await turn(text, input);
      await expect(used).toHaveText(shown);
      if (level) await expect(used).toHaveAttribute("data-level", level);
      else await expect(used).not.toHaveAttribute("data-level");
      if (name) await shot(page, `폰-양-${name}`);
    }
    await page.emulateMedia({ colorScheme: "dark" });
    await shot(page, "폰-양-빨강-어두운");
    await page.emulateMedia({ colorScheme: "light" });
    await turn("여섯", 99_850);
    await expect(used).toHaveText("10만 토큰");
    await expect(panel(page).getByText("앞부분은 빼고")).toHaveCount(0);
    await turn("일곱", 70_000);
    await expect(panel(page).getByText("대화가 길어 앞부분은 빼고 물었어요.")).toBeVisible();
    expect(claude.calls.at(-1)!.body.messages[0].content).not.toBe("하나");
    await expect(used).toHaveText("7만 토큰");
    await shot(page, "폰-양-넘침");
    // 새로 고쳐도 양과 색이 그대로다
    await page.reload();
    await button(page).click();
    await expect(used).toHaveText("7만 토큰");
  });
});

for (const [name, device] of [["폰", phone], ["iPad", pad]] as const) {
  test.describe(`공부 ${name}`, () => {
    test.use(device);
    test("공부만 하는 사람도 쓰고, 문제를 푸는 동안 '정답 확인'·'다음 문제'와 겹치지 않는다", async ({ page }) => {
      await signIn(page, "study", "/study");
      await apart(page, button(page), page.getByRole("navigation", { name: "공부 메뉴" }));
      await shot(page, `공부-${name}-홈`);
      await page.goto(`${server.origin}/study#pick`);
      await page.getByRole("button", { name: /풀기|시작/ }).last().click();
      const check = page.getByRole("button", { name: "정답 확인" });
      await expect(check).toBeVisible();
      await expect(button(page)).toHaveCount(1);
      await apart(page, button(page), check);
      for (const choice of await page.locator("ol.opts > li").all()) await apart(page, button(page), choice);
      await shot(page, `공부-${name}-풀기`);
      // 정답 확인 전: 정답 없이 문제만 같이 간다
      const no = (await page.getByRole("heading", { level: 1 }).textContent())![0];
      const sent = () => JSON.stringify(claude.calls.at(-1)!.body.messages.at(-1)!.content);
      await button(page).click();
      const together = panel(page).getByRole("status").filter({ hasText: "같이 봐요" });
      await expect(together).toContainText(`24회 ${no}번 문제를 같이 봐요`);
      await expect(together).toContainText("정답은 확인한 뒤에");
      claude.set({ answer: "과일의 색을 떠올려 보세요." });
      await ask(page, "힌트 좀 줘");
      await expect(panel(page).getByText("과일의 색을 떠올려")).toBeVisible();
      await shot(page, `공부-${name}-같이-보기-확인-전`);
      expect(sent()).toContain(`${no}번 과일 문제로 옳은 것은?`);
      expect(sent()).not.toContain("# 정답");
      // 빼면 문제가 가지 않고, 다시 넣을 수 있다
      await panel(page).getByRole("button", { name: `24회 ${no}번 문제 빼기` }).click();
      await ask(page, "점심 뭐 먹지?");
      await expect(panel(page).getByText("과일의 색을 떠올려")).toHaveCount(2);
      expect(sent()).not.toContain("과일 문제");
      await shot(page, `공부-${name}-문제-뺌`);
      await panel(page).getByRole("button", { name: `24회 ${no}번 문제 같이 보기` }).click();
      await expect(together).toBeVisible();
      await panel(page).getByRole("button", { name: "닫기" }).click();
      claude.set({ answer: ANSWER });
      await page.getByRole("button", { name: /정답 다/ }).click();
      await check.click();
      const next = page.getByRole("button", { name: /다음 문제|결과 보기/ });
      await apart(page, button(page), next);
      await shot(page, `공부-${name}-해설`);
      await button(page).click();
      await ask(page, "사과는 왜 빨개?");
      await expect(panel(page).getByText("김치찌개")).toBeVisible();
      await expect(together).not.toContainText("정답은 확인한 뒤에");
      const at = (await page.locator("ol.opts > li").allTextContents()).findIndex((t) => t.includes("정답 다")) + 1;
      expect(sent()).toContain(`# 정답\\n${at}번`);
      expect(sent()).toContain(`# 사용자의 답\\n${at}번`);
      await shot(page, `공부-${name}-대화`);
      await panel(page).getByRole("button", { name: "닫기" }).click();
      await next.click();
      await expect(check).toBeVisible();
      // 문제를 넘기면 다음 질문부터 새 문제를 본다
      const now = (await page.getByRole("heading", { level: 1 }).textContent())![0];
      expect(now).not.toBe(no);
      await button(page).click();
      await expect(together).toContainText(`24회 ${now}번 문제를 같이 봐요`);
      await ask(page, "이건?");
      await expect.poll(sent).toContain(`${now}번 과일 문제로 옳은 것은?`);
      expect(sent()).not.toContain("# 정답");
      await panel(page).getByRole("button", { name: "닫기" }).click();
      // 문제 화면을 나가면 같이 보는 문제가 없다
      await page.getByRole("button", { name: "그만 풀기" }).click();
      await button(page).click();
      await expect(panel(page)).toBeVisible();
      await expect(together).toHaveCount(0);
    });
  });
}
