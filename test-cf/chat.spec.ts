import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import type { Role } from "@/lib/role";
import { addVirtualAuthenticator } from "./passkey";
import { seedBooks } from "./fake/books";
import { fakeChat } from "./fake/chatd";
import { startServer, type Server } from "./server";

/** 공부 화면의 챗봇 — 채팅 서버는 진짜, claude는 가짜 */

const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
const { defaultBrowserType: _a, ...phone } = devices["iPhone 15"];
const { defaultBrowserType: _b, ...pad } = devices["iPad Pro 11 landscape"];
void [_a, _b];
const ANSWER = "점심 메뉴라면 **김치찌개**가 무난해요.\n\n- 빨리 나와요\n- 대개 만 원 안쪽이에요\n\n1. 식당을 고르고\n2. 12시 전에 가세요\n\n```\n<img src=x onerror=\"window.hacked=1\">\n```\n<b>굵게 아님</b>";

const NOTE = {
  lines: [{ kind: "title", text: "사과란" }, { kind: "text", id: "l1", text: "사과는 ==과일==이다." }, ...Array.from({ length: 12 }, (_, i) => ({ kind: "text", id: `l${i + 2}`, text: `과일 이야기 ${i + 1}째 줄` }))],
  summary: ["사과 = 빨강"], quiz: [], cites: {},
};

let server: Server;
let claude: Awaited<ReturnType<typeof fakeChat>>;
test.beforeAll(async () => {
  claude = await fakeChat();
  server = await startServer(8871, { seed: 1, args: claude.vars });
  claude.connect(server.origin);
  seedBooks(server);
  const questions = [1, 2, 3].map((no) => ({
    id: `24-01-0${no}`, subject: 1, chapter: 1, freq: 4, rate: 70, stem: `${no}번 과일 문제로 옳은 것은?`, box: null, choices: [`오답 가${no}`, `오답 나${no}`, `정답 다${no}`, `오답 라${no}`, `오답 마${no}`], answer: 2,
    explanation: "풀이의 첫 줄\n① 첫째\n② 둘째\n④ 넷째\n⑤ 다섯째", detail: null, notices: [],
  }));
  const input = join(server.state, "app.json");
  writeFileSync(input, JSON.stringify({ subjects: [{ id: 1, period: 1, title: "과일학" }], chapters: [{ subject: 1, no: 1, title: "사과" }], questions, notes: { "1-1": NOTE } }));
  execFileSync("node", ["tools/study/build-sql.mjs", input, server.state]);
  execFileSync("npx", ["wrangler", "d1", "execute", "newb", "--local", "--persist-to", server.state, "--file", join(server.state, "study.sql")], { env: { ...process.env, CI: "1" } });
});
test.afterAll(async () => {
  server?.stop();
  await claude?.close();
});
test.beforeEach(() => {
  claude.answer(ANSWER);
  server.sql("delete from scheduled_runs; delete from study_states; delete from study_attempts; delete from study_sessions; delete from study_adds");
});

async function signIn(page: Page, role: Role, path = "/study") {
  await addVirtualAuthenticator(page);
  await page.goto(`${server.origin}${path}?invite=${server.invite(role)}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expect(button(page)).toBeVisible();
}
const button = (page: Page) => page.getByRole("button", { name: "Claude에게 묻기" });
const panel = (page: Page) => page.getByRole("dialog").filter({ has: page.getByRole("log", { name: "대화" }) });
const field = (page: Page) => panel(page).getByRole("combobox", { name: "질문" });
const log = (page: Page) => panel(page).getByRole("log", { name: "대화" });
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

test("PC: 바로 묻고 답을 받고, HTML은 실행되지 않고, 새로 고쳐도 그 대화다. 목록에서 다시 열고 새로 시작한다", async ({ page }) => {
  await signIn(page, "owner");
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

  const { pid } = claude.last();
  await ask(page, "또 하나만");
  await expect(panel(page).getByText("김치찌개")).toHaveCount(2);
  // 켜 둔 세션 하나에 이어 묻는다
  expect(claude.last()).toMatchObject({ pid, text: "또 하나만" });

  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  await page.reload();
  await button(page).click();
  await expect(log(page)).toContainText("또 하나만");
  await panel(page).getByRole("button", { name: "새 대화" }).click();
  await expect(panel(page).getByText("무엇이든 물어보세요")).toBeVisible();
  await panel(page).getByRole("button", { name: "대화 목록" }).click();
  await page.getByRole("list", { name: "대화 목록" }).getByRole("button", { name: /점심 뭐 먹지/ }).first().click();
  await expect(log(page)).toContainText("또 하나만");
});

test("책을 찾는 동안 그렇다고 보이고, 책 글은 화면에 오지 않는다. 대화의 양이 색으로 보인다", async ({ page }) => {
  await signIn(page, "owner");
  await button(page).click();
  const bodies: string[] = [];
  page.on("response", async (r) => void (r.url().endsWith("/ask") && bodies.push(await r.text().catch(() => ""))));
  await ask(page, "책 발효");
  await expect(panel(page).getByText(/책을 (찾아보는|읽는) 중/)).toBeVisible();
  await shot(page, "PC-책-찾는-중");
  await expect(panel(page).getByText(/지어낸 빵 책, 10쪽/)).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "보내기" })).toBeVisible();
  expect(bodies.join()).not.toMatch(/따뜻한 곳/);

  const used = panel(page).locator(".chat-used");
  for (const [tokens, shown, level] of [[1_234, "1,244 토큰", null], [32_000, "3.2만 토큰", "orange"], [61_000, "6.1만 토큰", "red"]] as const) {
    await ask(page, `양 ${tokens}`);
    await expect(used).toHaveText(shown);
    if (level) await expect(used).toHaveAttribute("data-level", level);
    else await expect(used).not.toHaveAttribute("data-level");
    await expect(log(page)).toHaveAttribute("aria-busy", "false");
  }
});

test("멈추기, 오류와 다시 묻기", async ({ page }) => {
  await signIn(page, "owner");
  await button(page).click();
  await ask(page, "느리게");
  await expect(panel(page).getByText("찾아볼게요")).toBeVisible();
  await panel(page).getByRole("button", { name: "멈추기" }).click();
  await expect(panel(page).getByText("여기서 멈췄어요.")).toBeVisible();

  await ask(page, "한도");
  await expect(panel(page).getByRole("alert")).toContainText("한도를 다 썼어요");
  await shot(page, "PC-한도");
  await page.context().setOffline(true);
  await ask(page, "인터넷 없이");
  await expect(panel(page).getByRole("alert")).toContainText("연결이 끊겼어요");
  await page.context().setOffline(false);
  await panel(page).getByRole("button", { name: "다시 묻기" }).click();
  await expect(panel(page).getByText("김치찌개")).toBeVisible();
  await expect(panel(page).getByRole("alert")).toHaveCount(0);
  expect(claude.last().text).toBe("인터넷 없이");
});

test("공부만 하는 사람에게는 채팅 버튼이 없다", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await page.goto(`${server.origin}/study?invite=${server.invite("study")}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expect(page.getByRole("navigation", { name: "공부 메뉴" })).toBeVisible();
  await expect(button(page)).toHaveCount(0);
});

test("한글을 조합하는 중의 Enter는 보내지 않는다", async ({ page }) => {
  await signIn(page, "owner");
  await button(page).click();
  await field(page).fill("안녕");
  await field(page).dispatchEvent("keydown", { key: "Enter", isComposing: true, bubbles: true });
  await expect(field(page)).toHaveValue("안녕");
  await expect(log(page)).not.toContainText("안녕");
});

test.describe("폰", () => {
  test.use(phone);
  test("시트로 열리고, 뒤로 가기로 닫힌다", async ({ page }) => {
    await signIn(page, "owner");
    await shot(page, "폰-버튼");
    await button(page).click();
    await expect(field(page)).toBeFocused();
    await ask(page, "점심 뭐 먹지?");
    await expect(panel(page).getByText("김치찌개")).toBeVisible();
    await shot(page, "폰-밝은");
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

for (const [name, device] of [["폰", phone], ["iPad", pad]] as const) {
  test.describe(`공부 ${name}`, () => {
    test.use(device);
    test("문제를 푸는 동안 '정답 확인'·'다음 문제'와 겹치지 않는다", async ({ page }) => {
      await signIn(page, "owner");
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
      const sent = () => JSON.stringify(claude.last().content);
      await button(page).click();
      const together = panel(page).getByRole("status").filter({ hasText: "같이 봐요" });
      await expect(together).toContainText(`24회 ${no}번 문제를 같이 봐요`);
      await expect(together).toContainText("정답은 확인한 뒤에");
      claude.answer("과일의 색을 떠올려 보세요.");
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
      claude.answer(ANSWER);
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

for (const [name, device] of [["폰", phone], ["iPad", pad]] as const) {
  test.describe(`넣기 ${name}`, () => {
    test.use(device);
    const added = (page: Page) => page.getByRole("complementary", { name: "내가 더한 설명" });
    const preview = (page: Page) => panel(page).getByRole("region", { name: "넣을 글 미리보기" });
    const offer = (place: string, text: string) => claude.offer(place, text);

    test("노트: 누른 줄을 같이 보며 묻고, 미리보기에서 '넣기'를 눌러야 줄 아래에 들어간다. 고치고 지울 수 있다", async ({ page }) => {
      await signIn(page, "owner");
      await page.goto(`${server.origin}/study#note-1-1`);
      await button(page).click();
      const together = panel(page).getByRole("status").filter({ hasText: "같이 봐요" });
      await expect(together).toContainText("과일학 1장 노트를 같이 봐요");
      await shot(page, `넣기-${name}-노트-같이-보기`);
      await panel(page).getByRole("button", { name: "닫기" }).click();
      await page.getByRole("button", { name: "사과는 과일이다." }).click();
      await expect(button(page)).toHaveCount(1);
      for (const b of ["닫기", "저장"]) await apart(page, button(page), page.locator(".foot").getByRole("button", { name: b }));
      await shot(page, `넣기-${name}-줄을-누름`);
      await button(page).click();
      await expect(together).toContainText("누른 줄: 사과는 과일이다.");
      claude.answer("씨를 품은 열매라서 과일이에요.");
      await ask(page, "너무 추상적이야");
      await expect(panel(page).getByText("씨를 품은 열매라서")).toBeVisible();
      expect(JSON.stringify(claude.last().content)).toContain("# 사용자가 지금 누른 줄\\n[l1]");

      offer("l1", "씨를 품은 열매를 과일이라 한다.\n<b>예: 사과</b>");
      await panel(page).getByRole("button", { name: "노트에 넣기" }).click();
      await expect(panel(page).getByText("넣을 글을 다듬는 중")).toBeVisible();
      await expect(preview(page)).toContainText("과일학 1장 노트, ‘사과는 과일이다.’ 아래");
      await shot(page, `넣기-${name}-노트-미리보기`);
      // 누르기 전에는 저장되지 않는다
      expect(server.sql("select 'n=' || count(*) n from study_adds")).toContain("n=0");
      await expect(added(page)).toHaveCount(0);
      await preview(page).getByRole("button", { name: "넣기" }).click();
      await expect(preview(page).getByText("넣었어요")).toBeVisible();
      await expect(preview(page).getByRole("button", { name: "넣기" })).toHaveCount(0);
      await shot(page, `넣기-${name}-노트-넣음`);
      await panel(page).getByRole("button", { name: "닫기" }).click();
      await expect(page.locator(".ln").first().getByText("<b>예: 사과</b>")).toBeVisible();
      await page.locator(".foot").getByRole("button", { name: "닫기" }).click();
      await shot(page, `넣기-${name}-노트`);

      await page.reload();
      await expect(added(page)).toContainText("씨를 품은 열매를");
      await button(page).click();
      // 다시 열어도 미리보기가 있고, 또 눌러도 한 번만 들어간다
      await preview(page).getByRole("button", { name: "넣기" }).click();
      await expect(preview(page).getByText("넣었어요")).toBeVisible();
      expect(server.sql("select 'n=' || count(*) n from study_adds")).toContain("n=1");
      claude.answer("네.");
      await ask(page, "또 볼 것 있어?");
      await expect(panel(page).getByText("네.", { exact: true })).toBeVisible();
      expect(JSON.stringify(claude.last().content)).toContain("전에 더한 설명) 씨를 품은");
      await panel(page).getByRole("button", { name: "닫기" }).click();

      await page.getByRole("button", { name: "더한 설명 고치기" }).click();
      await page.getByLabel("더한 설명 고치기").fill("고친 설명");
      await shot(page, `넣기-${name}-노트-고치기`);
      await page.getByRole("button", { name: "저장" }).click();
      await expect(added(page)).toContainText("고친 설명");
      await page.getByRole("button", { name: "더한 설명 고치기" }).click();
      await page.getByRole("button", { name: "지우기" }).click();
      await expect(added(page)).toHaveCount(0);
      await page.reload();
      await expect(page.getByRole("button", { name: "사과는 과일이다." })).toBeVisible();
      await expect(added(page)).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });

    test("해설: 정답 확인 전에는 넣기가 없고, 확인한 뒤 화면에 보이는 선택지 아래에 들어간다", async ({ page }) => {
      await signIn(page, "owner");
      await page.goto(`${server.origin}/study#pick`);
      await page.getByRole("button", { name: /풀기|시작/ }).last().click();
      await expect(page.getByRole("button", { name: "정답 확인" })).toBeVisible();
      await button(page).click();
      claude.answer("색을 떠올려 보세요.");
      await ask(page, "힌트");
      await expect(panel(page).getByText("색을 떠올려")).toBeVisible();
      await expect(panel(page).getByRole("button", { name: "해설에 넣기" })).toHaveCount(0);
      // Claude가 말을 듣지 않고 도구를 불러도 미리보기가 생기지 않는다
      offer("1", "정답은 다번");
      await ask(page, "해설에 넣어줘");
      await expect(log(page)).toContainText("아직 정답 확인 전이다");
      await expect(preview(page)).toHaveCount(0);
      await expect(panel(page).getByText("정답은 다번")).toHaveCount(0);
      await panel(page).getByRole("button", { name: "닫기" }).click();

      await page.getByRole("button", { name: /정답 다/ }).click();
      await page.getByRole("button", { name: "정답 확인" }).click();
      const options = page.locator("ol.opts > li");
      const at = (await options.allTextContents()).findIndex((t) => t.includes("오답 나")) + 1;
      await button(page).click();
      claude.answer("파란 과일은 드물어요.");
      await ask(page, `${at}번은 왜 틀려?`);
      await expect(panel(page).getByText("파란 과일은 드물어요.")).toBeVisible();
      offer(`${at}`, "파란 과일은 드물다.");
      await panel(page).getByRole("button", { name: "해설에 넣기" }).click();
      await expect(preview(page)).toContainText(/문제 해설, ‘오답 나\d’ 아래/);
      await shot(page, `넣기-${name}-해설-미리보기`);
      // 인터넷이 끊겼으면 알리고, 다시 누르면 들어간다
      await page.route("**/api/study/adds", (r) => r.abort());
      await preview(page).getByRole("button", { name: "넣기" }).click();
      await expect(preview(page).getByRole("alert")).toBeVisible();
      await page.unroute("**/api/study/adds");
      await preview(page).getByRole("button", { name: "넣기" }).click();
      await expect(preview(page).getByText("넣었어요")).toBeVisible();
      await panel(page).getByRole("button", { name: "닫기" }).click();
      await expect(options.nth(at - 1)).toContainText("파란 과일은 드물다.");
      await options.nth(at - 1).scrollIntoViewIfNeeded();
      await shot(page, `넣기-${name}-해설`);
    });
  });
}
