import { readFileSync } from "node:fs";
import { devices, expect, test, type Page } from "@playwright/test";
import { addVirtualAuthenticator } from "./passkey";
import { startServer, type Server } from "./server";

/** 화면에서 HTML 책과 문제 파일을 올려 읽고 푼다. 자료는 모두 지어낸 것이다 */

const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
const EXAMPLE = /```json\n([^]*?)```/.exec(readFileSync("docs/STUDY_FILES.md", "utf8"))![1];
const BOOK = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>생각 다루기</title><style>
:root{color-scheme:light dark;--bg:light-dark(#faf9f5,#262624);--ink:light-dark(#141413,#faf9f5)}body{margin:0;padding:24px;background:var(--bg);color:var(--ink);font:18px/1.75 sans-serif;word-break:keep-all}h1,h2{font-family:serif;font-weight:500}</style></head>
<body><nav><ul><li><a href="#c1">1장</a></li><li><a href="#c9">9장</a></li></ul></nav><h1>생각 다루기</h1>
${Array.from({ length: 12 }, (_, c) => `<h2 id="c${c + 1}">${c + 1}장</h2>${Array.from({ length: 8 }, (_, p) => `<p>${c + 1}장의 ${p + 1}번째 문단이다. 떠오른 생각과 있었던 일을 나누어 적는다.</p>`).join("")}`).join("")}
<p id="probe">아직</p><script>
let seen="막힘";try{seen=parent.document.title+document.cookie}catch{}
fetch("${"/api/study/overview"}",{credentials:"include"}).then(r=>r.ok?"뚫림":"막힘",()=>"막힘").then(api=>document.getElementById("probe").textContent=seen+api)
</script></body></html>`;

let server: Server;
test.beforeAll(async () => {
  server = await startServer(8838);
  server.sql(`insert into study_subjects values (1, 1, '과일학'); insert into study_chapters values (1, 1, '사과');
    insert into study_questions (id, subject, chapter, freq, rate, stem, choices, answer, explanation) values ('24-01-01', 1, 1, 4, 50, '사과 문제', '["가","나","다"]', 2, '풀이')`);
});
test.afterAll(() => server?.stop());

async function open(page: Page, errors: string[], role: "study" | "owner") {
  page.on("pageerror", (e) => errors.push(e.message));
  await addVirtualAuthenticator(page);
  await page.goto(`${server.origin}/study?invite=${server.invite(role)}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/남았어요|오늘이에요|수고했어요/);
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("main")].every((m) => m.scrollWidth <= m.clientWidth));
const { defaultBrowserType: _a, ...phone } = devices["iPhone 15"];
const { defaultBrowserType: _b, ...pad } = devices["iPad Pro 11 landscape"];
void [_a, _b];

test.describe.configure({ mode: "serial" });
for (const [name, device] of [["폰", phone], ["iPad", pad]] as const) {
  test.describe(name, () => {
    test.use(device);

    test("책을 올려 읽고, 다시 열면 읽던 자리다. 책은 newb에 닿지 못한다", async ({ page }) => {
      const errors: string[] = [];
      await open(page, errors, "owner");
      await page.getByRole("link", { name: "노트", exact: true }).filter({ visible: true }).click();
      await page.getByRole("link", { name: /^책/ }).click();
      await page.getByRole("link", { name: "책이나 문제 올리기" }).click();
      await page.getByLabel("올릴 파일").setInputFiles([
        { name: "책.html", mimeType: "text/html", buffer: Buffer.from(BOOK) },
        { name: "틀린.json", mimeType: "application/json", buffer: Buffer.from(EXAMPLE.replace('"answer": 3', '"answer": 9')) },
      ]);
      await expect(page.getByText("책을 올렸어요: 생각 다루기")).toBeVisible();
      await expect(page.getByText("올리지 못한 파일: 틀린.json")).toBeVisible();
      await expect(page.getByText("수리능력 1장 문제 1번 정답: 선택지 수보다 커요")).toBeVisible();
      expect(await fits(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/shelf-upload-${name}.png` });
      await page.getByRole("button", { name: "뒤로" }).click();
      await page.getByRole("link", { name: /생각 다루기/ }).click();
      const book = page.frameLocator("iframe.book");
      await expect(book.locator("#probe")).toHaveText("막힘막힘");
      // 목차는 책 안에서 옮겨 간다
      await book.getByRole("link", { name: "9장" }).click();
      await expect(book.getByRole("heading", { name: "9장" })).toBeInViewport();
      await expect(page.locator(".top small")).toHaveText(/^[67]\d%$/);
      await page.screenshot({ path: `${SHOTS}/shelf-book-${name}.png` });
      await page.getByRole("button", { name: "책장으로" }).click();
      await expect(page.getByText(/^[67]\d% 읽었어요$/)).toBeVisible();
      expect(await fits(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/shelf-books-${name}.png` });
      await expect.poll(() => server.sql("select block from study_book_places"), { timeout: 15_000 }).toMatch(/\d/);
      await page.reload();
      await page.getByRole("link", { name: /생각 다루기/ }).click();
      await expect(book.getByRole("heading", { name: "9장" })).toBeInViewport();
      expect(errors).toEqual([]);
    });

    test("NCS를 올려 풀고, 사회복지사 화면으로 돌아온다", async ({ page }) => {
      const errors: string[] = [];
      await open(page, errors, "owner");
      await page.goto(`${server.origin}/study#upload`);
      await page.getByLabel("올릴 파일").setInputFiles({ name: "ncs.json", mimeType: "application/json", buffer: Buffer.from(EXAMPLE) });
      await expect(page.getByText("NCS: 문제 1개와 노트 1개를 넣었어요")).toBeVisible();
      await page.goto(`${server.origin}/study`);
      const pick = async (from: string, to: string) => {
        await page.getByRole("button", { name: from }).click();
        await page.getByRole("option", { name: to }).click();
      };
      await pick("사회복지사 1급", "NCS");
      await expect(page.getByRole("heading", { level: 1, name: "1문제 중 0개" })).toBeVisible();
      await expect(page.getByText(/회독|합격 120점/)).toHaveCount(0);
      expect(await fits(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/ncs-home-${name}.png`, fullPage: true });
      await page.getByRole("button", { name: "바로 풀기" }).click();
      await expect(page.getByRole("img", { name: /막대그래프/ })).toBeVisible();
      await expect(page.getByRole("cell", { name: "250" })).toBeVisible();
      expect(await page.getByRole("img", { name: /막대그래프/ }).evaluate((e: HTMLImageElement) => e.naturalWidth > 0 && e.clientHeight > 50)).toBe(true);
      await page.getByRole("button", { name: /25%/ }).click();
      await page.getByRole("button", { name: "정답 확인" }).click();
      await expect(page.getByText("맞았어요")).toBeVisible();
      await expect(page.getByText("50 ÷ 200 = 0.25이므로")).toBeVisible();
      await expect(page.getByText(/정답률|책 해설 그대로/)).toHaveCount(0);
      expect(await fits(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/ncs-solve-${name}.png` });
      await page.getByRole("button", { name: "결과 보기" }).click();
      await page.getByRole("button", { name: "홈으로" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "1문제 중 1개" })).toBeVisible();
      // 고른 시험과 단원이 남아 있어도 다른 화면들이 열린다
      for (const [tab, title] of [["풀기", "어떤 문제를 풀까요?"], ["즐겨찾기", "즐겨찾기"], ["성취도", "성취도"], ["노트", "정리 노트"]] as const) {
        await page.getByRole("link", { name: tab, exact: true }).filter({ visible: true }).click();
        await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
        expect(await fits(page)).toBe(true);
      }
      await page.getByRole("link", { name: /자료 해석/ }).filter({ visible: true }).first().click();
      await expect(page.getByRole("cell", { name: "20%" })).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/ncs-note-${name}.png` });
      await page.goto(`${server.origin}/study`);
      await pick("NCS", "사회복지사 1급");
      await expect(page.getByText("1월 9일까지 모든 문제 한 번씩")).toBeVisible();
      server.sql("delete from study_attempts; delete from study_states; delete from study_sessions");
      expect(errors).toEqual([]);
    });

    test("공부만 하는 사람은 책을 읽지만 올리지 못한다", async ({ page }) => {
      const errors: string[] = [];
      await open(page, errors, "study");
      await page.getByRole("button", { name: /책 읽기/ }).click();
      await expect(page.getByRole("link", { name: /생각 다루기/ })).toBeVisible();
      await expect(page.getByRole("link", { name: "책이나 문제 올리기" })).toHaveCount(0);
      expect(await page.evaluate(() => fetch("/api/study/packs/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"exam":1}' }).then((r) => r.status))).toBe(403);
      expect(errors).toEqual([]);
    });
  });
}
