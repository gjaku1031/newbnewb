import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { devices, expect, test, type Page } from "@playwright/test";
import { addVirtualAuthenticator } from "../e2e/passkey";
import { startServer, type Server } from "./server";

/** 공부 화면 — 폰과 iPad 크기로 고르기 → 풀기 → 해설 → 결과. 문제는 모두 지어낸 것이다 */

const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
const cite = { book: "지어낸 책 2026년판", page: 12, title: "과일의 색", lines: ["사과는 익으면 빨갛다."] };
const question = (no: number, chapter: number, more: object = {}) => ({
  id: `24-01-0${no}`, subject: 1, chapter, freq: 4, rate: 70, stem: `${no}번 과일 문제로 옳은 것은?`, box: null,
  choices: [`오답 가${no}`, `오답 나${no}`, `정답 다${no}`, `오답 라${no}`, `오답 마${no}`], answer: 2,
  explanation: "풀이의 첫 줄\n① 첫째가 틀린 까닭\n② 둘째가 틀린 까닭\n④ 넷째가 틀린 까닭\n⑤ 다섯째가 틀린 까닭", detail: null, notices: [], ...more,
});
const DATA = {
  subjects: [{ id: 1, period: 1, title: "과일학" }, { id: 2, period: 1, title: "채소학" }],
  chapters: [{ subject: 1, no: 1, title: "사과" }, { subject: 1, no: 2, title: "배" }, { subject: 2, no: 1, title: "당근" }],
  questions: [
    question(1, 1, {
      detail: { why: ["사과는 ==빨갛다==.[[c1]]"], choices: ["가 설명", "나 설명", "맞는 설명[[c1]]", "라 설명", "마 설명"], tip: "사과는 빨강", cites: { c1: cite } },
      notices: [{ kind: "error", book: "② 사과는 파랗다", right: "사과는 빨갛다" }, { kind: "memo", title: "지금은 달라졌어요", text: "작은 메모" }],
    }),
    question(2, 1), question(3, 1), question(4, 1), question(5, 1), question(6, 2), question(7, 2),
  ],
  notes: {
    "1-1": {
      lines: [{ kind: "title", text: "사과란" }, { kind: "text", id: "l1", text: "사과는 ==과일==이다.[[c1]]", questions: ["24-01-01"] }],
      summary: ["사과 = 빨강"], quiz: [{ questionId: "24-01-01", about: "사과", text: "사과는 빨갛다", truth: true, why: "익으면 빨갛다" }], cites: { c1: cite },
    },
  },
};

let server: Server;
test.beforeAll(async () => {
  server = await startServer(8798);
  // 실제 자료를 넣는 도구(tools/study)로 그대로 넣어 본다
  const input = join(server.state, "app.json");
  writeFileSync(input, JSON.stringify(DATA));
  execFileSync("node", ["tools/study/build-sql.mjs", input, server.state]);
  const run = (file: string) =>
    execFileSync("npx", ["wrangler", "d1", "execute", "newb", "--local", "--json", "--persist-to", server.state, "--file", join(server.state, file)], { encoding: "utf8", env: { ...process.env, CI: "1" } });
  run("study.sql");
  const checks = (JSON.parse(run("study-check.sql")) as { results: { name: string; ok: number }[] }[]).flatMap((r) => r.results);
  expect(checks.filter((c) => c.ok !== 1)).toEqual([]);
});
test.afterAll(() => server?.stop());
test.beforeEach(() => void server.sql("delete from study_states; delete from study_attempts; delete from study_sessions; delete from study_memos"));

async function open(page: Page, errors: string[], role: "study" | "owner" = "study") {
  page.on("pageerror", (e) => errors.push(e.message));
  await addVirtualAuthenticator(page);
  await page.goto(`${server.origin}/study?invite=${server.invite(role)}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/남았어요|오늘이에요|수고했어요/);
}
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("main")].every((m) => m.scrollWidth <= m.clientWidth));
const count = (sql: string) => Number(/"n": (\d+)/.exec(server.sql(`select (${sql}) n`))?.[1] ?? /(\d+)\s*│\s*\n?└/.exec(server.sql(`select (${sql}) n`))?.[1]);

const { defaultBrowserType: _a, ...phone } = devices["iPhone 15"];
const { defaultBrowserType: _b, ...pad } = devices["iPad Pro 11 landscape"];
void [_a, _b];

for (const [name, device] of [["폰", phone], ["iPad", pad]] as const) {
  test.describe(name, () => {
    test.use(device);

    test("단원을 골라 풀고, 해설·발췌·책 오류를 보고, 결과에서 다시 푼다", async ({ page }) => {
      const errors: string[] = [];
      await open(page, errors);
      await page.screenshot({ path: `${SHOTS}/공부-${name}-홈.png` });
      const menu = page.getByRole("navigation", { name: "공부 메뉴" });

      await menu.getByRole("link", { name: "풀기" }).click();
      await page.getByRole("button", { name: "단원별" }).click();
      await page.getByRole("button", { name: /^단원:/ }).click();
      await page.screenshot({ path: `${SHOTS}/공부-${name}-목록.png` });
      await page.getByRole("option", { name: "2장 배" }).click();
      await expect(page.getByText("전체 2문제")).toBeVisible();
      await page.getByRole("button", { name: /^단원:/ }).press("ArrowDown");
      await page.keyboard.press("Home");
      await page.keyboard.press("Enter");
      await expect(page.getByText("전체 5문제")).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/공부-${name}-고르기.png` });
      await page.getByRole("button", { name: "5문제 시작" }).click();

      for (let i = 1; i <= 5; i++) {
        await expect(page.getByText(`${i} / 5`)).toBeVisible();
        const first = (await page.getByRole("heading", { level: 1 }).textContent())!.startsWith("1번");
        // 자세한 해설이 있는 1번은 틀리고, 나머지는 맞힌다
        await page.getByRole("button", { name: first ? /오답 가/ : /정답 다/ }).click();
        await page.getByRole("button", { name: "정답 확인" }).click();
        const verdict = page.getByRole("status").filter({ hasText: /맞았어요|정답은/ });
        if (first) {
          await expect(verdict).toContainText("정답은");
          // 정답 번호는 화면에 놓인 자리다
          const at = Number(/(\d)번/.exec((await verdict.textContent())!)![1]);
          await expect(page.locator("li.opt").nth(at - 1)).toContainText("정답 다1");
          if (name === "폰") await page.getByRole("button", { name: "해설 보기" }).click();
          await expect(page.getByRole("heading", { name: "왜 이 답일까요" })).toBeInViewport();
          await expect(page.getByText("책에 오류가 있어 보여요")).toBeVisible();
          await expect(page.getByText("준비 중이에요")).toHaveCount(0);
          await page.screenshot({ path: `${SHOTS}/공부-${name}-해설.png` });
          await page.getByRole("button", { name: "각주 1, 과일의 색 발췌 보기" }).first().click();
          await expect(page.getByRole("dialog")).toContainText("사과는 익으면 빨갛다.");
          await page.screenshot({ path: `${SHOTS}/공부-${name}-발췌.png` });
          await page.keyboard.press("Escape");
          await expect(page.getByRole("dialog")).toHaveCount(0);
          await page.getByRole("button", { name: "즐겨찾기" }).click();
        } else {
          await expect(verdict).toHaveText("맞았어요");
          await page.getByText("자세한 해설은 준비 중이에요").scrollIntoViewIfNeeded();
          await page.screenshot({ path: `${SHOTS}/공부-${name}-짧은-해설.png` });
        }
        expect(await noOverflow(page)).toBe(true);
        await page.getByRole("button", { name: i < 5 ? "다음 문제" : "결과 보기" }).click();
      }
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("5문제 중 4개 맞음");
      await expect(page.getByText("1번 과일 문제로 옳은 것은?")).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/공부-${name}-결과.png` });
      await page.getByRole("button", { name: "이 문제만 다시 풀기" }).click();
      await expect(page.getByText("1 / 1")).toBeVisible();

      // 뒤로 나가면 홈에서 이어 풀 수 있고, 성취도와 즐겨찾기에 남아 있다
      await page.getByRole("link", { name: "그만 풀기" }).click();
      await expect(page.getByRole("button", { name: "이어서 풀기" })).toBeVisible();
      await menu.getByRole("link", { name: "성취도" }).click();
      await expect(page.getByRole("link", { name: /사과/ })).toContainText("잘함");
      await page.screenshot({ path: `${SHOTS}/공부-${name}-성취도.png` });
      await menu.getByRole("link", { name: "즐겨찾기" }).click();
      await expect(page.getByRole("button", { name: /1번 과일 문제/ })).toContainText("틀렸던 문제");
      await page.screenshot({ path: `${SHOTS}/공부-${name}-즐겨찾기.png` });
      expect(errors).toEqual([]);
    });

    test("주인에게는 화면마다 오른쪽 위에 일 / 공부 전환이 있고, 문제를 푸는 동안에는 없다", async ({ page }) => {
      const errors: string[] = [];
      await open(page, errors, "owner");
      const toggle = page.getByRole("group", { name: "일과 공부 전환" });
      await page.screenshot({ path: `${SHOTS}/공부-${name}-주인.png` });
      for (const to of ["홈", "풀기", "즐겨찾기", "노트", "성취도"]) {
        await page.getByRole("navigation", { name: "공부 메뉴" }).getByRole("link", { name: to }).click();
        const at = (await toggle.boundingBox())!;
        const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
        expect(title.x + title.width <= at.x || title.y >= at.y + at.height, `${to}: 제목과 겹치지 않음`).toBe(true);
        // 화면 오른쪽 위, 다른 것에 가리거나 겹치지 않게
        expect(page.viewportSize()!.width - at.x - at.width, `${to}: 오른쪽 끝`).toBeLessThan(60);
        // 오른쪽 단이 있는 화면이면 (비어 있거나 노트 목록처럼 한 단이면 없다)
        const tops = await page.locator(".cols > div:nth-child(2) > *").evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => r.top));
        expect(Math.min(...tops), `${to}: 오른쪽 단과 겹치지 않음`).toBeGreaterThanOrEqual(at.y + at.height);
        await page.screenshot({ path: `${SHOTS}/공부-${name}-주인-${to}.png` });
        expect(await noOverflow(page)).toBe(true);
      }
      await page.getByRole("link", { name: "홈" }).click();
      await page.getByRole("button", { name: "바로 풀기" }).click();
      await expect(page.getByText("1 / 5")).toBeVisible();
      await expect(toggle).toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test("모르는 문제는 찍지 않고 해설을 보고, '모름'으로 남는다. 인터넷이 끊겨도 된다", async ({ page, context }) => {
      const errors: string[] = [];
      await open(page, errors);
      await page.getByRole("button", { name: "바로 풀기" }).click();
      await expect(page.getByText("1 / 5")).toBeVisible();
      const dunno = page.getByRole("button", { name: /^모르겠어요/ });
      for (let i = 1; i <= 5; i++) {
        await expect(page.getByText(`${i} / 5`)).toBeVisible();
        // 늘 마지막 선택지 아래에 있다
        const under = (await dunno.boundingBox())!.y;
        for (const o of await page.locator("button.opt").all()) expect((await o.boundingBox())!.y).toBeLessThan(under);
        if (i === 1) {
          await dunno.scrollIntoViewIfNeeded();
          await page.screenshot({ path: `${SHOTS}/공부-${name}-모르겠어요.png` });
        }
        if (i === 2) await context.setOffline(true);
        if (i <= 2) {
          // 하나를 골라 두었다가 마음을 바꿔도 된다
          if (i === 2) await page.getByRole("button", { name: /오답 가/ }).click();
          await dunno.click();
          await expect(page.getByRole("status").filter({ hasText: /^정답은 \d번이에요$/ })).toBeVisible();
          await expect(page.getByText("내 답")).toHaveCount(0);
          await expect(dunno).toHaveCount(0);
          await expect(page.getByRole("button", { name: "헷갈려요" })).toHaveCount(0);
          expect(await noOverflow(page)).toBe(true);
          await page.screenshot({ path: `${SHOTS}/공부-${name}-모름-해설.png` });
        } else {
          await page.getByRole("button", { name: i === 3 ? /오답 가/ : /정답 다/ }).click();
          await page.getByRole("button", { name: "정답 확인" }).click();
        }
        if (i === 3) await context.setOffline(false);
        await page.getByRole("button", { name: i < 5 ? "다음 문제" : "결과 보기" }).click();
      }
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("5문제 중 2개 맞음");
      await expect(page.getByText("모름", { exact: true })).toHaveCount(2);
      await expect(page.getByText("틀림", { exact: true })).toHaveCount(1);
      await page.screenshot({ path: `${SHOTS}/공부-${name}-모름-결과.png` });
      await expect(page.getByText("인터넷이 연결되면")).toHaveCount(0);
      expect(count("select count(*) from study_attempts where picked = -1 and ok = 0")).toBe(2);
      expect(count("select count(*) from study_states where stage = 0 and due = date('now', '+9 hours', '+1 day')")).toBe(3);
      await page.getByRole("link", { name: "홈" }).click();
      await expect(page.getByRole("button", { name: /못 맞힌 문제 풀기/ })).toContainText("모두 3문제");
      await page.getByRole("link", { name: "풀기", exact: true }).click();
      await page.screenshot({ path: `${SHOTS}/공부-${name}-모름-고르기.png` });
      expect(errors).toEqual([]);
    });

    test("노트를 읽고 주석을 달고 퀴즈를 푼다", async ({ page }) => {
      const errors: string[] = [];
      await open(page, errors);
      await page.getByRole("navigation", { name: "공부 메뉴" }).getByRole("link", { name: "노트" }).click();
      await page.getByRole("link", { name: "1. 사과" }).click();
      await page.getByRole("button", { name: "사과는 과일이다." }).click();
      await page.getByLabel("고른 줄에 주석 달기").fill("강의에서 강조");
      await page.screenshot({ path: `${SHOTS}/공부-${name}-노트.png` });
      await page.getByRole("button", { name: "저장" }).click();
      await expect(page.getByText("내 주석: 강의에서 강조")).toBeVisible();
      await page.reload();
      await expect(page.getByText("내 주석: 강의에서 강조")).toBeVisible();
      await page.getByRole("button", { name: "퀴즈" }).click();
      await page.getByRole("button", { name: "맞다", exact: true }).click();
      await expect(page.getByText("맞았어요")).toBeVisible();
      expect(await noOverflow(page)).toBe(true);
      expect(errors).toEqual([]);
    });
  });
}

test("인터넷이 끊겨도 푼 답을 잃지 않고, 돌아오면 한 번만 저장한다", async ({ page, context }) => {
  const errors: string[] = [];
  await open(page, errors);
  await page.getByRole("button", { name: "바로 풀기" }).click();
  await expect(page.getByText("1 / 5")).toBeVisible();
  await context.setOffline(true);
  for (const i of [2, 3]) {
    await page.getByRole("button", { name: /정답 다/ }).click();
    await page.getByRole("button", { name: "정답 확인" }).click();
    await page.getByRole("button", { name: "헷갈려요" }).click();
    await page.getByRole("button", { name: "다음 문제" }).click();
    await expect(page.getByText(`${i} / 5`)).toBeVisible();
  }
  await expect(page.getByText("인터넷이 연결되면 답 2개를 저장해요.")).toBeVisible();
  expect(count("select count(*) from study_attempts")).toBe(0);
  await context.setOffline(false);
  await expect(page.getByText("인터넷이 연결되면")).toHaveCount(0);
  expect(count("select count(*) from study_attempts where unsure = 1")).toBe(2);
  // 새로 열어도 푼 자리에서 이어진다
  await page.reload();
  await expect(page.getByText("3 / 5")).toBeVisible();
  expect(errors).toEqual([]);
});

test("한 기기에서 공부용으로 풀다 끊긴 답은, 주인으로 로그인해도 버려지거나 섞이지 않고 다시 로그인하면 저장된다", async ({ page, context }) => {
  const errors: string[] = [];
  await open(page, errors);
  const mine = await context.cookies();
  await page.getByRole("button", { name: "바로 풀기" }).click();
  await page.route("**/api/study/answers", (route) => route.abort());
  await page.getByRole("button", { name: /정답 다/ }).click();
  await page.getByRole("button", { name: "정답 확인" }).click();
  await expect(page.getByText("인터넷이 연결되면 답 1개를 저장해요.")).toBeVisible();
  const left = () => page.evaluate(() => JSON.parse(localStorage.getItem("study.answers.study") ?? "[]").length);

  // 열려 있던 화면이 주인의 로그인으로 보내는 경우 (다른 탭에서 로그인을 바꿈)
  await context.clearCookies();
  const other = await context.newPage();
  await open(other, errors, "owner");
  await page.unroute("**/api/study/answers");
  const [refused] = await Promise.all([page.waitForResponse("**/api/study/answers"), page.evaluate(() => window.dispatchEvent(new Event("online")))]);
  expect(refused.status()).toBe(403);
  expect(await left()).toBe(1);

  // 주인으로 새로 열어도 남의 답은 보이지도 보내지도 않는다
  await other.getByRole("navigation", { name: "공부 메뉴" }).getByRole("link", { name: "성취도" }).click();
  await expect(other.getByText("인터넷이 연결되면")).toHaveCount(0);
  expect(await left()).toBe(1);
  expect(count("select count(*) from study_attempts")).toBe(0);
  await other.close();

  await context.clearCookies();
  await context.addCookies(mine);
  await page.goto(`${server.origin}/study#home`);
  await page.reload();
  await expect.poll(left).toBe(0);
  expect(count("select count(*) from study_attempts where who = 'study'")).toBe(1);
  expect(count("select count(*) from study_attempts")).toBe(1);
  expect(errors).toEqual([]);
});
