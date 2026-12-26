import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { devices, expect, test, type Page } from "@playwright/test";
import { settled } from "./layers";
import { addVirtualAuthenticator } from "./passkey";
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
      lines: [{ kind: "title", text: "사과란" }, { kind: "text", id: "l1", text: "사과는 ==과일==이다.[[c1]]", questions: ["24-01-01"] }, ...Array.from({ length: 40 }, (_, i) => ({ kind: "text", id: `m${i}`, text: `과일 이야기 ${i + 1}째 줄`, ...(i === 30 && { questions: ["24-01-02"] }) }))],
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
test.beforeEach(() => void server.sql("delete from study_states; delete from study_attempts; delete from study_sessions; delete from study_memos; delete from study_plans; delete from study_steps; delete from study_learned; delete from study_mocks; delete from study_sheets"));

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
const { defaultBrowserType: _c, ...android } = devices["Pixel 7"];
void [_a, _b, _c];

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
          // 뒤로 가기는 발췌만 닫고, 풀던 문제는 그대로다
          await settled(page, false);
          await page.getByRole("button", { name: "각주 1, 과일의 색 발췌 보기" }).first().click();
          await expect(page.getByRole("dialog")).toBeVisible();
          await settled(page, true);
          await page.goBack();
          await expect(page.getByRole("dialog")).toHaveCount(0);
          await expect(page.getByText(`${i} / 5`)).toBeVisible();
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

      // 나가면 고르던 화면이고, 성취도와 즐겨찾기에 남아 있다
      await page.getByRole("button", { name: "그만 풀기" }).click();
      await expect(page.getByText("전체 5문제")).toBeVisible();
      await menu.getByRole("link", { name: "성취도" }).click();
      await expect(page.getByRole("link", { name: /사과/ })).toContainText("잘함");
      await page.screenshot({ path: `${SHOTS}/공부-${name}-성취도.png` });
      await menu.getByRole("link", { name: "즐겨찾기" }).click();
      await expect(page.getByRole("button", { name: /1번 과일 문제/ })).toContainText("틀렸던 문제");
      await page.screenshot({ path: `${SHOTS}/공부-${name}-즐겨찾기.png` });
      expect(errors).toEqual([]);
    });

    test("주인: 일 / 공부 전환과 메뉴가 일 화면과 같은 자리에 있고, 문제를 푸는 동안에는 없다", async ({ page }) => {
      const errors: string[] = [];
      await open(page, errors, "owner");
      const toggle = page.getByRole("group", { name: "일과 공부 전환" });
      const wide = name === "iPad";
      /** 화면이 넘어갈 때까지. 넘어가는 중에는 떠나는 화면의 메뉴를 재게 된다 */
      const arrived = async (menu: "메뉴" | "공부 메뉴") => {
        await expect(page.getByRole("navigation", { name: menu, exact: true }).filter({ visible: true })).toHaveCount(1);
        await expect(toggle).toHaveCount(1);
      };
      /** 전환과 메뉴의 자리와 모양 */
      const look = async () => ({
        toggle: await toggle.boundingBox(),
        // 폰의 아래 메뉴도 칸과 아이콘의 자리가 같다
        ...(!wide && { tabs: await page.locator("nav:visible a").evaluateAll((all) => all.map((e) => [e, e.querySelector("svg")!].map((x) => x.getBoundingClientRect().toJSON()))) }),
        ...(wide && {
          menu: await page.locator("aside:has([aria-label='일과 공부 전환'])").evaluate((e) => [e.getBoundingClientRect().width, getComputedStyle(e).backgroundColor]),
          first: await page.locator("aside nav a").first().evaluate((e) => [e.getBoundingClientRect().toJSON(), getComputedStyle(e).fontSize]),
          // 세로 화면에는 없다
          fold: await page.locator("aside:has([aria-label='일과 공부 전환']) > button").boundingBox(),
        }),
      });
      await page.goto(`${server.origin}/tasks`);
      await expect(toggle).toBeVisible();
      const work = await look();
      await page.screenshot({ path: `${SHOTS}/일관성-${name}-일.png` });
      await toggle.getByRole("link", { name: "공부" }).click();
      await expect(page.getByRole("heading", { level: 1 })).toContainText(/남았어요|오늘이에요|수고했어요/);
      for (const to of ["홈", "풀기", "즐겨찾기", "노트", "성취도"]) {
        await page.getByRole("navigation", { name: "공부 메뉴" }).getByRole("link", { name: to }).click();
        await expect(page.getByRole("navigation", { name: "공부 메뉴" }).getByRole("link", { name: to })).toHaveAttribute("aria-current", "page");
        expect(await look(), to).toEqual(work);
        await page.screenshot({ path: `${SHOTS}/공부-${name}-주인-${to}.png` });
        expect(await noOverflow(page)).toBe(true);
      }
      if (wide) {
        // 접은 것은 일 화면에서도 접혀 있다
        await page.getByRole("button", { name: "메뉴 접기" }).click();
        await page.screenshot({ path: `${SHOTS}/공부-${name}-접힘.png` });
        const folded = await look();
        expect(folded.menu![0]).toBe(76);
        await toggle.getByRole("link", { name: "일", exact: true }).click();
        await expect(page).toHaveURL(/\/tasks$/);
        await arrived("메뉴");
        expect(await look()).toEqual(folded);
        await page.keyboard.press("Control+\\");
        await toggle.getByRole("link", { name: "공부" }).click();
        await arrived("공부 메뉴");
        await expect(page.getByRole("button", { name: "메뉴 접기" })).toBeVisible();
        // 세로로 돌려도 메뉴는 왼쪽에 남는다
        const size = page.viewportSize()!;
        await page.setViewportSize({ width: size.height, height: size.width });
        const upright = await look();
        await page.screenshot({ path: `${SHOTS}/공부-${name}-세로.png` });
        expect(await noOverflow(page)).toBe(true);
        await toggle.getByRole("link", { name: "일", exact: true }).click();
        await expect(page).toHaveURL(/\/tasks$/);
        await arrived("메뉴");
        expect(await look()).toEqual(upright);
        await page.setViewportSize(size);
        await toggle.getByRole("link", { name: "공부" }).click();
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
      await page.getByRole("button", { name: "홈으로" }).click();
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

test.describe("회독 계획", () => {
  test.use(phone);

  /** 쉬는 날은 몫이 많으므로, 언제 돌려도 평일(1월 5일 화요일)에 보는 것으로 한다 */
  const onTuesday = (page: Page, startedOn: string) =>
    page.route("**/api/study/overview", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({ response, json: { ...body, today: "2027-01-05", plan: body.plan && { ...body.plan, startedOn } } });
    });

  /** 문제 n개를 모두 맞힌다 */
  const solveAll = async (page: Page, n: number) => {
    for (let i = 1; i <= n; i++) {
      await expect(page.getByText(`${i} / ${n}`)).toBeVisible();
      await page.getByRole("button", { name: /정답 다/ }).click();
      await page.getByRole("button", { name: "정답 확인" }).click();
      await page.getByRole("button", { name: i === n ? "결과 보기" : "다음 문제" }).click();
    }
  };

  test("시작하면 버튼 하나로 노트 → OX 퀴즈 → 문제 → 다음 것으로 이어지고, 나가면 늘 홈이다", async ({ page }) => {
    const errors: string[] = [];
    await onTuesday(page, "2027-01-05");
    await open(page, errors);
    await page.screenshot({ path: `${SHOTS}/공부-계획-시작.png` });
    await page.getByRole("button", { name: "오늘부터 시작" }).click();
    await expect(page.getByRole("heading", { name: "오늘은 5문제예요" })).toBeVisible();
    await expect(page.getByText("노트 → OX 퀴즈 → 문제 5개")).toBeVisible();
    await page.getByRole("button", { name: "계획 시작 취소" }).click();
    await page.getByRole("button", { name: "오늘부터 시작" }).click();
    await page.getByRole("button", { name: /^시작하기/ }).click();

    await expect(page.getByRole("heading", { level: 1, name: "사과" })).toBeVisible();
    await page.getByRole("button", { name: "다 읽었어요. OX 퀴즈로" }).click();
    await expect(page.getByRole("button", { name: "맞다", exact: true })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("button", { name: /^시작하기.*OX 퀴즈/ })).toBeVisible();
    await page.getByRole("button", { name: /^시작하기/ }).click();
    await page.getByRole("button", { name: "맞다", exact: true }).click();
    await page.getByRole("button", { name: "문제 5개 풀기", exact: true }).click();
    await solveAll(page, 5);
    await expect(page.getByText("오늘 것을 다 했어요.")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/공부-계획-결과.png` });
    await page.getByRole("button", { name: "조금 더 하기" }).click();
    await expect(page.getByText("1 / 2")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("heading", { name: "오늘 것을 다 했어요" })).toBeVisible();
    await expect(page.getByText("7문제 중 5")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/공부-계획-다함.png` });
    expect(await noOverflow(page)).toBe(true);
    expect(errors).toEqual([]);
  });

  test("밀린 것은 그대로 남아 오래된 것부터 하고, 건너뛰고 문제부터 풀 수 있다", async ({ page }) => {
    const errors: string[] = [];
    server.sql(`insert into study_plans (who, started_on) values ('study', '2027-01-04')`);
    await onTuesday(page, "2027-01-04");
    await open(page, errors);
    await expect(page.getByRole("heading", { name: "밀린 것까지 7문제예요" })).toBeVisible();
    await expect(page.getByText(/^월요일 것 5문제가 밀렸어요\. 오래된 것부터 이어서 해요\.$/)).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/공부-계획-밀림.png` });
    await page.getByRole("link", { name: "날마다 할 것 보기" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "날마다 할 것" })).toBeVisible();
    await expect(page.getByText("5문제 밀림")).toBeVisible();
    await expect(page.locator("[aria-current=date]")).toBeInViewport();
    expect(await noOverflow(page)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/공부-계획-보기.png` });
    await page.getByRole("button", { name: "뒤로" }).click();
    await page.getByRole("button", { name: /^시작하기/ }).click();
    await page.getByRole("button", { name: "건너뛰고 문제 5개 풀기" }).click();
    await solveAll(page, 5);
    await page.getByRole("button", { name: /^다음: .*2장 문제 2개/ }).click();
    await solveAll(page, 2);
    await page.getByRole("button", { name: "조금 더 하기" }).click();
    // 1회독을 다 풀었으니 2회독이 열린다
    await expect(page.getByText(/^1 \/ \d$/)).toBeVisible();
    await page.goBack();
    await expect(page.getByText("오늘 계획, 2회독")).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe("최종 복습", () => {
  test.use(phone);

  test("모의고사를 풀고 채점하고 틀린 문제의 해설을 본다. 나갔다 와도 인터넷이 끊겨도 고른 답이 남는다. 이어서 마라톤을 칸이 다 찰 때까지 푼다", async ({ page, context }) => {
    test.setTimeout(300_000);
    const errors: string[] = [];
    // 2회독이 다 남은 채로 1월 14일이 되어도 모의고사가 열린다
    server.sql(`insert into study_plans (who, started_on, round) values ('study', '2026-12-26', 2);
      insert into study_states (who, question_id, tries, last_ok, round, answer_at) select 'study', id, 1, 1, 1, 0 from study_questions`);
    await page.route("**/api/study/overview", async (r) => {
      const response = await r.fetch();
      await r.fulfill({ response, json: { ...(await response.json()), today: "2027-01-14" } });
    });
    await open(page, errors);
    await expect(page.getByRole("heading", { name: "모의고사 1회 1교시" })).toBeVisible();
    await expect(page.getByRole("region", { name: "오늘 계획" })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/공부-마지막주-홈.png` });
    await page.getByRole("button", { name: "시작하기" }).first().click();
    await expect(page.getByRole("heading", { name: "7문제, 7분" })).toBeVisible();
    await page.getByRole("button", { name: "시작하기" }).click();

    await expect(page.getByRole("timer")).toHaveText(/^[67]:\d\d$/);
    await expect(page.locator(".chat-button")).toBeHidden();
    await page.getByRole("button", { name: /정답 다/ }).click();
    await page.getByRole("button", { name: "다음", exact: true }).click();
    await page.getByRole("button", { name: /오답 가/ }).click();
    await page.screenshot({ path: `${SHOTS}/공부-모의고사.png` });
    expect(await noOverflow(page)).toBe(true);
    await expect.poll(() => server.sql("select picks from study_mocks")).toContain('\\"1\\":0');
    await page.reload();
    await expect(page.getByText("답안 보기, 2 / 7")).toBeVisible();
    await expect(page.getByRole("button", { name: /오답 가/ })).toHaveAttribute("aria-pressed", "true");

    await context.setOffline(true);
    for (let i = 3; i <= 6; i++) {
      await page.getByRole("button", { name: "다음", exact: true }).click();
      await page.getByRole("button", { name: /정답 다/ }).click();
    }
    await page.getByRole("button", { name: "다음", exact: true }).click();
    await page.locator(".foot").getByRole("button", { name: "답안 보기", exact: true }).click();
    await expect(page.getByText("안 고른 문제가 1개 있어요.")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/공부-모의고사-답안.png` });
    await page.getByRole("button", { name: "채점하기" }).click();
    await expect(page.getByText("인터넷 연결을 확인해 주세요.")).toBeVisible();
    await context.setOffline(false);
    await page.getByRole("button", { name: "채점하기" }).click();

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("7문제 중 5개 맞음");
    await expect(page.getByText("합격선 5개를 넘었어요.")).toBeVisible();
    expect(await noOverflow(page)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/공부-모의고사-결과.png` });
    expect(count("select count(*) from study_attempts where who = 'study'")).toBe(7);
    await page.getByRole("button", { name: "틀린 문제 2개 해설 보기" }).click();
    await expect(page.getByText("1 / 2")).toBeVisible();
    await expect(page.getByText("내 답")).toBeVisible();
    await expect(page.getByRole("button", { name: "헷갈려요" })).toHaveCount(0);
    await page.getByRole("button", { name: "다음 문제" }).click();
    await expect(page.getByText("2 / 2")).toBeVisible();
    await page.getByRole("button", { name: "다 봤어요" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("7문제 중 5개 맞음");
    await page.getByRole("button", { name: "홈으로" }).click();

    // 모의고사에서 틀린 두 문제가 마라톤에 들어와 있다
    await expect(page.getByRole("heading", { name: "모의고사를 모두 봤어요" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "2문제 중 0문제 완료" })).toBeVisible();
    await page.getByRole("button", { name: "칸 보기" }).click();
    await page.getByRole("button", { name: "시작하기" }).click();
    const lap = async (go: string) => {
      for (let i = 1; i <= 7; i++) {
        await expect(page.getByText(`${i} / 7`)).toBeVisible();
        await page.getByRole("button", { name: /정답 다/ }).click();
        await page.getByRole("button", { name: "정답 확인" }).click();
        await page.getByRole("button", { name: i === 7 ? "결과 보기" : "다음 문제" }).click();
      }
      await expect(page.getByText(go)).toBeVisible();
    };
    const rest = () => server.sql("update study_states set answered_at = '2026-01-01T00:00:00.000Z'");
    rest();
    await lap("2칸 중 0칸 완료");
    rest();
    await page.getByRole("button", { name: "이어서 10문제" }).click();
    await lap("모두 완료했어요.");
    await page.getByRole("button", { name: "칸 보기" }).click();
    await expect(page.getByText("어려웠던 2문제를 모두 완료했어요.")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/공부-마라톤-끝.png` });
    await page.getByRole("button", { name: "한 바퀴 더" }).click();
    await expect(page.getByText(/어려웠던 2문제 중 0문제를 완료했어요/)).toBeVisible();
    await page.getByRole("button", { name: "뒤로" }).click();
    await expect(page.getByRole("heading", { name: "2문제 중 0문제 완료" })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("시간이 다 되면 거기까지 채점할지 더 풀지 고른다", async ({ page }) => {
    const errors: string[] = [];
    await open(page, errors);
    await page.goto(`${server.origin}/study#mock-1-1`);
    await page.getByRole("button", { name: "시작하기" }).click();
    await expect(page.getByRole("timer")).toBeVisible();
    server.sql("update study_mocks set started_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-9 minutes')");
    await page.reload();
    await expect(page.getByRole("heading", { name: "시간이 다 됐어요" })).toBeVisible();
    await page.getByRole("button", { name: "시간 넘겨 더 풀기" }).click();
    await expect(page.getByRole("timer")).toHaveText("2분 넘김");
    await page.getByRole("button", { name: /정답 다/ }).click();
    await page.getByRole("button", { name: /^답안 보기/ }).click();
    await page.getByRole("button", { name: "채점하기" }).click();
    await expect(page.getByText("7문제 중 1개, 시간을 2분 넘김")).toBeVisible();
    await expect(page.getByText("1교시는 과락이에요.")).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe("이것만 봐", () => {
  test.use(phone);
  test("낱말을 눌러 확인하고 외운 줄을 지운다. 인터넷이 없어도 다시 열리고, 그때 지운 것은 나중에 저장된다", async ({ page, context }) => {
    test.setTimeout(300_000);
    const errors: string[] = [];
    const sheet = {
      subjects: [{ subject: 1, lines: [{ id: "s1-1", chapter: 1, text: "사과는 ==빨강==이다." }, { id: "s1-2", chapter: 1, text: "배는 ==노랑==이다." }] }],
      tables: [{ title: "과일 연도표", head: ["과일", "연도"], rows: [{ id: "t1-1", cells: ["사과", "1900년"] }] }],
    };
    server.sql(`insert into study_sheets (id, body) values ('lastday', '${JSON.stringify(sheet)}')`);
    server.sql("insert into study_attempts (id, who, question_id, picked, ok, unsure, ms, created_at) values ('x', 'study', '24-01-02', 0, 0, 0, 1, '2026-12-01 00:00:00')");
    await open(page, errors);
    await page.goto(`${server.origin}/study#last`);
    await page.reload();
    await expect(page.getByText("4줄 남았어요")).toBeVisible();
    await page.getByRole("button", { name: "답 보기" }).click();
    await expect(page.getByText("정답 다2")).toBeVisible();
    await page.getByRole("button", { name: "외웠어요" }).click();
    await page.getByRole("button", { name: "다음: 과일학" }).click();
    await expect(page.getByText("빨강")).toHaveCount(0);
    await page.getByRole("button", { name: "가린 낱말 보기" }).first().click();
    await expect(page.getByText("빨강")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/공부-이것만봐.png` });
    await page.getByRole("button", { name: "외웠어요" }).first().click();
    await expect(page.getByText("2줄 남았어요")).toBeVisible();
    await page.getByRole("button", { name: "방금 지운 줄 되돌리기" }).click();
    await expect(page.getByText("3줄 남았어요")).toBeVisible();
    await page.getByRole("button", { name: "외웠어요" }).first().click();
    await expect.poll(() => count("select count(*) from study_learned")).toBe(2);
    await expect(page.getByText("인터넷 없이도 열려요")).toBeVisible({ timeout: 30_000 });
    expect(await noOverflow(page)).toBe(true);

    await context.setOffline(true);
    await page.goto(`${server.origin}/study#last`);
    await page.reload();
    await expect(page.getByText("2줄 남았어요")).toBeVisible();
    await page.getByRole("button", { name: "다 보기" }).click();
    await expect(page.getByText("노랑")).toBeVisible();
    await page.getByRole("button", { name: "외웠어요" }).click();
    await page.reload();
    await expect(page.getByText("1줄 남았어요")).toBeVisible();
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(() => count("select count(*) from study_learned")).toBe(3);
    expect(errors).toEqual([]);

    // 로그아웃하면 받아 둔 것도 지운다
    await context.clearCookies();
    await page.reload();
    await expect.poll(() => page.evaluate(async () => (await caches.keys()).length)).toBe(0);
  });
});

/**
 * docs/STUDY_PLAN.md '화면 이동'의 표. 나가는 방법 세 가지가 늘 같은 곳으로 간다.
 * 브라우저 버튼이 없는 홈 화면 앱에서는 '화면의 버튼'과 '뒤로 가기'(밀기, Android 뒤로 버튼)만 쓴다.
 */
for (const [name, device] of [["iPhone", phone], ["Android", android], ["iPad", pad]] as const) {
  test.describe(`이동 ${name}`, () => {
    test.use(device);
    const menu = (page: Page, to: string) => page.getByRole("navigation", { name: "공부 메뉴" }).getByRole("link", { name: to, exact: true }).click();
    const at = (page: Page, hash: string | RegExp) => expect.poll(() => new URL(page.url()).hash).toMatch(typeof hash === "string" ? new RegExp(hash === "home" ? "^$" : `^#${hash}$`) : hash);
    const solving = async (page: Page, n = 1, size = 1) => {
      await expect(page.getByText(`${n} / ${size}`, { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: /^모르겠어요/ })).toBeVisible();
      await at(page, /^#solve-/);
    };
    const answer = async (page: Page, last = false) => {
      await page.getByRole("button", { name: /^모르겠어요/ }).click();
      await page.getByRole("button", { name: last ? "결과 보기" : "다음 문제" }).click();
    };
    const exit = (page: Page, how: string, label = "그만 풀기") => (how === "뒤로" ? page.goBack() : page.getByRole("button", { name: label }).click());

    for (const how of ["X", "뒤로"])
      test(`${how === "X" ? "X로" : "뒤로 가기로"} 나가면 들어온 곳의 보던 자리로 간다`, async ({ page }) => {
        const errors: string[] = [];
        await open(page, errors);

        // 홈 → 문제 여러 개 → 한 번에 홈. 풀던 묶음은 이어서 풀 수 있다
        await page.getByRole("button", { name: "바로 풀기" }).click();
        await solving(page, 1, 5);
        await answer(page);
        await answer(page);
        await solving(page, 3, 5);
        await exit(page, how);
        await at(page, "home");
        await expect(page.getByText("5문제 중 3번째")).toBeVisible();

        // 노트 → 문제 → 노트의 보던 줄
        await menu(page, "노트");
        await page.getByRole("link", { name: "1. 사과" }).click();
        await page.getByRole("button", { name: "24회 2번" }).scrollIntoViewIfNeeded();
        const scroll = () => page.locator(".note main").evaluate((e) => e.scrollTop);
        const before = await scroll();
        expect(before).toBeGreaterThan(200);
        await page.getByRole("button", { name: "24회 2번" }).click();
        await solving(page);
        await exit(page, how);
        await at(page, "note-1-1");
        await expect.poll(scroll).toBeCloseTo(before, -1);

        // 노트의 퀴즈 → 문제를 풀고 결과까지 → 보던 탭과 퀴즈
        await page.getByRole("button", { name: "퀴즈" }).click();
        await page.getByRole("button", { name: "맞다", exact: true }).click();
        await page.getByRole("button", { name: "이 문제 풀기" }).click();
        await solving(page);
        await answer(page, true);
        await at(page, /^#result-/);
        // 결과에서 다시 풀어도 들어온 곳은 그대로다
        await page.getByRole("button", { name: "이 문제만 다시 풀기" }).click();
        await solving(page);
        await answer(page, true);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("1문제 중 0개 맞음");
        await page.reload();
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("1문제 중 0개 맞음");
        await exit(page, how, "노트로 돌아가기");
        await at(page, "note-1-1");
        await expect(page.getByText("정답은 O. 익으면 빨갛다")).toBeVisible();
        if (how === "X" && name !== "iPad") await page.getByRole("button", { name: "뒤로", exact: true }).click();
        else await page.goBack();
        await at(page, "notes");
        await page.goBack();
        await at(page, "home");
        // 노트에서 한 문제를 풀었어도 원래 풀던 묶음이 남아 있다
        await expect(page.getByText("5문제 중 3번째")).toBeVisible();
        await page.getByRole("button", { name: "이어서 풀기" }).click();
        await solving(page, 3, 5);
        await page.reload();
        await solving(page, 3, 5);
        await exit(page, how);
        await at(page, "home");

        // 성취도 → 단원 → 노트 → 문제, 한 칸씩
        await menu(page, "성취도");
        await page.getByRole("link", { name: /1\. 사과/ }).click();
        await page.getByRole("link", { name: "노트 보기" }).click();
        await page.getByRole("button", { name: "24회 1번" }).click();
        await solving(page);
        await exit(page, how);
        await at(page, "note-1-1");
        await exit(page, how, "뒤로");
        await at(page, "chapter-1-1");
        await page.getByRole("button", { name: /이 단원 \d문제 풀기/ }).click();
        await solving(page, 1, 5);
        await exit(page, how);
        await at(page, "chapter-1-1");
        await exit(page, how, "뒤로");
        await at(page, "progress");

        // 즐겨찾기 → 문제 → 고른 조건 그대로
        server.sql("insert into study_states (who, question_id, favorite_at) values ('study', '24-01-06', '2026-12-13') on conflict do update set favorite_at = excluded.favorite_at");
        await menu(page, "즐겨찾기");
        await page.getByRole("button", { name: /^정렬:/ }).click();
        await page.getByRole("option", { name: "단원 순" }).click();
        await page.getByRole("button", { name: /6번 과일 문제/ }).click();
        await solving(page);
        await exit(page, how);
        await at(page, "saved");
        await expect(page.getByRole("button", { name: /^정렬:/ })).toContainText("단원 순");

        // 고르기 → 문제
        await menu(page, "풀기");
        await page.getByRole("button", { name: "5문제 시작" }).click();
        await solving(page, 1, 5);
        await exit(page, how);
        await at(page, "pick");
        // 메뉴를 여러 번 오갔어도 뒤로 한 번이면 홈
        await page.goBack();
        await at(page, "home");
        expect(errors).toEqual([]);
      });

    test("바로 연 화면은 윗단계로 나간다", async ({ page, context }) => {
      const errors: string[] = [];
      await open(page, errors);
      await page.getByRole("button", { name: "바로 풀기" }).click();
      await solving(page, 1, 5);
      const link = page.url();
      const enter = async (url: string) => {
        const fresh = await context.newPage();
        await fresh.goto(url);
        return fresh;
      };
      for (const how of ["X", "뒤로"]) {
        const solve = await enter(link);
        await solving(solve, 1, 5);
        await exit(solve, how);
        await at(solve, /^#chapter-1-[12]$/);
        await exit(solve, how, "뒤로");
        await at(solve, "progress");
        await solve.goBack();
        await at(solve, "home");
        await solve.close();
        const note = await enter(`${server.origin}/study#note-1-1`);
        await expect(note.getByRole("heading", { level: 1, name: "사과" })).toBeVisible();
        if (how === "X" && name !== "iPad") await note.getByRole("button", { name: "뒤로", exact: true }).click();
        else await note.goBack();
        await at(note, "notes");
        await note.close();
      }
      // 예전 주소로 열면 홈
      const old = await enter(`${server.origin}/study#solve`);
      await expect(old.getByRole("button", { name: "바로 풀기" })).toBeVisible();
      expect(errors).toEqual([]);
    });

    test("일 / 공부를 여러 번 오가도 뒤로 가기가 쌓이지 않는다", async ({ page }) => {
      const errors: string[] = [];
      await open(page, errors, "owner");
      const to = (label: string) => page.getByRole("group", { name: "일과 공부 전환" }).getByRole("link", { name: label }).click();
      const length = () => page.evaluate(() => history.length);
      await menu(page, "노트");
      await page.getByRole("link", { name: "1. 사과" }).click();
      const deep = await length();
      for (let i = 0; i < 3; i++) {
        await to("일");
        await expect.poll(() => new URL(page.url()).pathname).toBe("/tasks");
        await to("공부");
        await expect(page.getByRole("heading", { level: 1 })).toContainText(/남았어요|오늘이에요|수고했어요/);
        await at(page, "home");
        await menu(page, "노트");
        await page.getByRole("link", { name: "1. 사과" }).click();
        await at(page, "note-1-1");
      }
      expect(await length()).toBe(deep);
      await page.goBack();
      await at(page, "notes");
      await page.goBack();
      await at(page, "home");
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
