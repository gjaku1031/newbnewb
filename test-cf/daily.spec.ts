import { expect, test as base, type Page } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import type { Db } from "@/worker/db/client";
import { wikiComments, wikiPages as pagesTable, wikiRevisions } from "@/worker/db/schema";
import { submitRevision } from "@/worker/services/wiki";
import { addVirtualAuthenticator } from "../e2e/passkey";
import { startServer, type Server } from "./server";

/** Claude가 없어도 쓰는 일상 기능: 위키 변경·주석, 주의할 점, 질문, 재배치, 복습, 설정 — 누르고, 새로고침해도 남는지 */

const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
const REPORT = "weekly-report";
const CARD = "corporate-card";
const ERP = "erp-expense";

/** Claude가 만들어 둔 변경들 (만드는 기능은 아직 없어 미리 넣는다) */
async function prepare(db: Db) {
  const pages = await db.select().from(pagesTable).where(inArray(pagesTable.slug, [REPORT, CARD, ERP]));
  const submit = async (slug: string, body: (b: string) => string, message: string, more: { commentIds?: string[] } = {}) => {
    const { title, summary, body: text } = pages.find((p) => p.slug === slug)!;
    const before = { title, summary, body: text };
    const edits = more.commentIds?.map((commentId) => ({ commentId, note: "마감 시각을 고쳤어요", applied: true }));
    return submitRevision(db, { slug, before, after: { ...before, body: body(text) }, message, author: "claude", edits, ...more });
  };
  await db.insert(wikiComments).values({ id: "pc1", slug: REPORT, anchor: null, text: "17:00까지 → 16:30까지", at: "2026-12-12 09:00:00", status: "open" });
  const made = [
    await submit(REPORT, (b) => b.replaceAll("17:00", "16:30"), "주석 1개 반영", { commentIds: ["pc1"] }),
    await submit(CARD, (b) => `${b}\n\n첫째 변경 [[${ERP}]]`, "첫째"),
    await submit(CARD, (b) => `${b}\n\n둘째 변경`, "둘째"),
  ];
  const conflict = { ref: { kind: "page" as const, slug: CARD, title: "법인카드 사용 규정" }, excerpt: "17:00", changed: "16:30", reason: "시각이 서로 달라요" };
  await db.update(wikiRevisions).set({ status: "pending", conflicts: [conflict] }).where(inArray(wikiRevisions.id, made.map((r) => r.id)));
  const reviewing = await submit(ERP, (b) => `${b}\n\n검토 중인 변경`, "검토 중인 변경");
  await db.update(wikiRevisions).set({ id: "rev-reviewing" }).where(eq(wikiRevisions.id, reviewing.id));
}

let server: Server;
const test = base.extend<{ app: Page }>({
  /** 로그인한 화면. 시험이 끝났을 때 화면 오류가 없어야 한다 */
  app: async ({ page }, run) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !(m.location().url.endsWith("/api/auth/me") && m.text().includes("401")) && errors.push(`${m.text()} ${m.location().url}`));
    await addVirtualAuthenticator(page);
    await page.goto(`${server.origin}/?invite=${server.invite()}`);
    await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
    await expect(page.getByRole("link", { name: "설정" }).first()).toBeVisible();
    await run(page);
    expect(errors).toEqual([]);
  },
});
test.beforeAll(async () => void (server = await startServer(8797, { seed: 1, prepare })));
test.afterAll(() => server?.stop());

const workspace = async (page: Page) => (await (await page.request.get(`${server.origin}/api/workspace`)).json()) as WorkspaceSnapshot;
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });
/** 누르고 그 저장이 끝날 때까지 */
async function saves(page: Page, name: string, act: () => Promise<unknown>) {
  const done = page.waitForResponse((r) => r.url().endsWith(`/api/rpc/${name}`));
  await act();
  expect((await done).status(), name).toBe(200);
}
const history = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: /^변경 이력/ }) });

test("위키: 확인 대기인 변경을 펼쳐 보고 반영하면 문서·이력·주석이 바뀌고 새로고침해도 남는다", async ({ app: page }) => {
  await page.goto(`${server.origin}/wiki`);
  await expect(page.getByRole("heading", { name: /확인 대기/ })).toContainText("4");
  await page.goto(`${server.origin}/wiki/${REPORT}`);
  const article = page.locator("article");
  await expect(article.getByText("모순 1건이 있어 반영하지 않았어요")).toBeVisible();
  await expect(history(page).getByRole("listitem")).toHaveCount(3);
  await expect(history(page).getByRole("button", { name: /v3.*확인 대기/ })).toContainText(/\+[1-9]/);
  await article.getByRole("button", { name: "변경 내용" }).click();
  await expect(article.getByText("마감 시각을 고쳤어요").first()).toBeVisible();
  await shot(page, "6-위키-확인-대기");

  await saves(page, "applyRevision", () => page.getByRole("button", { name: "그래도 반영" }).click());
  await expect(article.getByText("반영하지 않았어요")).toHaveCount(0);
  await expect(history(page).getByRole("button", { name: /v3.*반영됨/ })).toBeVisible();
  await page.reload();
  await expect(article.getByText("v3").first()).toBeVisible();
  await expect(article).toContainText("16:30");
  await history(page).getByRole("button", { name: /v3.*반영됨/ }).click();
  await history(page).scrollIntoViewIfNeeded();
  await expect(history(page).getByText("본문 변경 없음")).toHaveCount(0);
  await shot(page, "7-위키-반영-뒤-이력");
  const ws = await workspace(page);
  expect(ws.wiki.comments.find((c) => c.id === "pc1")?.status).toBe("applied");
});

test("위키: 같은 문서의 변경 두 개 — 하나를 반영하면 나머지는 덮어쓰지 않고, 취소할 수 있다", async ({ app: page }) => {
  await page.goto(`${server.origin}/wiki/${CARD}`);
  const article = page.locator("article");
  const card = (message: string) => article.locator("section").filter({ hasText: "반영하지 않았어요" }).filter({ hasText: message });
  await saves(page, "applyRevision", () => card("첫째").getByRole("button", { name: "그래도 반영" }).click());
  await expect(card("첫째")).toHaveCount(0);
  await saves(page, "applyRevision", () => card("둘째").getByRole("button", { name: "그래도 반영" }).click());
  await expect(card("둘째")).toContainText("문서가 바뀜");
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "8-위키-문서가-바뀜");
  expect((await workspace(page)).wiki.pages.find((p) => p.slug === CARD)!.body).toContain("첫째 변경");
  // 본문의 링크도 바뀐 본문대로
  expect((await workspace(page)).wiki.pages.find((p) => p.slug === CARD)!.links).toContain(ERP);

  await saves(page, "cancelRevision", () => card("둘째").getByRole("button", { name: "취소" }).click());
  await page.reload();
  await expect(history(page).getByRole("button", { name: /둘째.*취소/ })).toBeVisible();
  await expect(article).toContainText("첫째 변경");
  await expect(article.getByText("반영하지 않았어요")).toHaveCount(0);
});

test("위키: 검토 중이면 가볍게 묻기만 하다가, 끝나면 화면이 바뀐다", async ({ app: page }) => {
  await page.goto(`${server.origin}/wiki/${ERP}`);
  await expect(page.getByText(/Claude가 v\d+ 검토 중/)).toBeVisible();
  let heavy = 0;
  let light = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/workspace")) heavy++;
    if (r.url().endsWith("/api/work")) light++;
  });
  await expect.poll(() => light, { timeout: 15_000 }).toBeGreaterThan(2);
  expect(heavy).toBe(0);
  server.sql("update wiki_revisions set status = 'pending', updated_at = '2999-01-01 00:00:00.000' where id = 'rev-reviewing'");
  await expect(page.getByText("반영하지 않았어요")).toBeVisible({ timeout: 15_000 });
  expect(heavy).toBe(1);
  // 이력도 새로 받는다
  await expect(history(page).getByRole("button", { name: /확인 대기/ })).toBeVisible();
  // 모순이 하나도 없이 기다리는 것은 검토를 안 한 변경이다
  await expect(page.getByRole("region", { name: "변경 확인" })).toContainText("모순 검토를 안 해서");
  await page.goto(`${server.origin}/wiki`);
  await expect(page.getByRole("listitem").filter({ hasText: "검토 중인 변경" })).toContainText("검토 안 함");
  await expect(page.locator("body")).not.toContainText("모순 0건");
});

test("위키: 이력을 못 받으면 알리고 다시 받을 수 있다", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await page.goto(`${server.origin}/?invite=${server.invite()}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expect(page.getByRole("link", { name: "설정" }).first()).toBeVisible();
  await page.route("**/revisions", (r) => r.abort());
  await page.goto(`${server.origin}/wiki/ppt-template-rules`);
  await expect(page.getByText("변경 이력을 불러오지 못했어요.")).toBeVisible();
  await page.unroute("**/revisions");
  await page.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(history(page).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByText("변경 이력을 불러오지 못했어요.")).toHaveCount(0);
});

test("주석: 달고 고치고 지운다", async ({ app: page }) => {
  await page.goto(`${server.origin}/wiki/${REPORT}`);
  const panel = page.getByRole("region", { name: "주석" });
  await panel.getByRole("button", { name: "문서에 주석" }).click();
  await panel.getByLabel("주석 내용").fill("예시를 하나 더 넣어 주세요");
  await saves(page, "addComment", () => panel.getByRole("button", { name: "추가", exact: true }).click());
  await page.reload();
  await panel.getByText("예시를 하나 더 넣어 주세요").hover();
  await panel.getByRole("button", { name: "주석 수정", exact: true }).click();
  await panel.getByLabel("주석 내용").fill("예시를 두 개 넣어 주세요");
  await saves(page, "updateComment", () => panel.getByRole("button", { name: "저장", exact: true }).click());
  await page.reload();
  await expect(panel.getByText("예시를 두 개 넣어 주세요")).toBeVisible();
  await shot(page, "9-주석");
  await panel.getByText("예시를 두 개 넣어 주세요").hover();
  await saves(page, "deleteComment", () => panel.getByRole("button", { name: "주석 삭제", exact: true }).click());
  await page.reload();
  // 이 문서에는 처음부터 반영을 기다리는 주석이 하나 있다 (앞 시험이 반영했으면 없다) → 지운 것이 없어졌는지만 본다
  await expect(panel.getByRole("heading", { name: "주석 0" })).toBeVisible();
  await expect(panel.getByText("예시를 두 개 넣어 주세요")).toHaveCount(0);
  expect((await workspace(page)).wiki.comments.filter((c) => c.slug === REPORT && c.status === "open")).toEqual([]);
});

test("복습했음을 누르면 다음 날짜가 밀리고, 되돌릴 수 있다", async ({ app: page }) => {
  const counts = async () => Object.fromEntries((await workspace(page)).wiki.pages.map((p) => [p.slug, p.review.reviewCount]));
  const before = await counts();
  await page.goto(`${server.origin}/wiki`);
  await saves(page, "markReviewed", () => page.getByRole("button", { name: "복습했음" }).first().click());
  const after = await counts();
  expect(Object.keys(after).filter((k) => after[k] === before[k] + 1)).toHaveLength(1);
  await saves(page, "setReview", () => page.getByTitle("되돌리기").click());
  expect(await counts()).toEqual(before);
});

test("주의할 점: 추가하고, 다시 보고(연달아 눌러도 한 번), 익혔어요로 보관한다", async ({ app: page }) => {
  const point = "보고서 첫 줄은 결론부터";
  await page.goto(`${server.origin}/wiki/cautions`);
  await page.getByRole("button", { name: "추가", exact: true }).click();
  await page.getByLabel("주의할 점", { exact: true }).fill(point);
  await page.getByLabel("무엇이 문제였는지").fill("시간순으로 썼음");
  await saves(page, "saveCaution", () => page.getByRole("button", { name: "저장", exact: true }).click());
  const id = (await workspace(page)).cautions.find((c) => c.point === point)!.id;
  // 다시 볼 날이 된 것으로
  server.sql(`update cautions set next_review = '2026-01-01' where id = '${id}'`);
  await page.reload();
  const card = page.locator(`[id="${id}"]`);
  await expect(card).toContainText(point);
  await shot(page, "10-주의할-점");
  await saves(page, "reviewCaution", () => card.getByRole("button", { name: "다시 봤어요" }).dblclick());
  expect((await workspace(page)).cautions.find((c) => c.id === id)!.review.intervalDays).toBe(2);
  await saves(page, "setCautionArchived", () => card.getByRole("button", { name: "익혔어요" }).click());
  await page.reload();
  expect((await workspace(page)).cautions.find((c) => c.id === id)!.archived).toBe(true);
});

test("질문: 피드백과 알아온 답이 남는다", async ({ app: page }) => {
  const q = (await workspace(page)).questions.find((x) => x.status === "open" && x.missing.some((m) => !m.done))!;
  await page.goto(`${server.origin}/questions/${q.id}`);
  await saves(page, "setQuestionFeedback", () => page.getByRole("button", { name: "맞았어요" }).first().click());
  await page.getByLabel("알아온 답 입력").first().fill("표준 단가표만 넣어도 된대요");
  await saves(page, "answerMissing", () => page.getByRole("button", { name: "답 저장" }).first().click());
  await page.reload();
  await expect(page.getByText("표준 단가표만 넣어도 된대요")).toBeVisible();
  await shot(page, "11-질문-알아온-답");
  expect((await workspace(page)).questions.find((x) => x.id === q.id)!.feedback).toBe("up");
});

test("질문: '할 일로 등록'은 질문 제목이 채워진 새 항목 창을 열고, 만들면 그 항목이 열린다", async ({ app: page }) => {
  const q = (await workspace(page)).questions.find((x) => x.missing.length > 0)!;
  server.sql(`update questions set item_id = null where id = '${q.id}'`);
  await page.goto(`${server.origin}/questions/${q.id}`);
  const before = (await workspace(page)).items.length;
  const sheet = page.getByRole("dialog", { name: "새 항목" });
  await page.getByRole("button", { name: "할 일로 등록" }).click();
  await expect(sheet.getByLabel("제목")).toHaveValue(q.question);
  await sheet.getByRole("button", { name: "취소" }).click();
  await expect(sheet).toHaveCount(0);
  expect((await workspace(page)).items).toHaveLength(before);

  await page.getByRole("button", { name: "할 일로 등록" }).click();
  await saves(page, "saveItem", () => sheet.getByRole("button", { name: "만들기" }).click());
  await expect(page.getByRole("dialog").getByLabel("제목", { exact: true })).toHaveValue(q.question);
  expect((await workspace(page)).items.filter((i) => i.title === q.question && i.kind === "task")).toHaveLength(1);
});

test("재배치: 반영하면 날짜가 바뀌고 다시 누를 수 없다", async ({ app: page }) => {
  await page.goto(`${server.origin}/reschedule`);
  await saves(page, "applyReschedule", () => page.getByRole("button", { name: "선택한 변경 캘린더에 반영" }).click());
  await expect(page.getByRole("button", { name: "반영 완료" })).toBeDisabled();
  await page.reload();
  await expect(page.getByRole("button", { name: "반영 완료" })).toBeDisabled();
  await shot(page, "12-재배치-반영-뒤");
  const ws = await workspace(page);
  expect(ws.reschedule!.items.every((c) => c.accepted)).toBe(true);
  for (const c of ws.reschedule!.items) expect(ws.items.find((i) => i.id === c.itemId)!.start!.slice(0, 10)).toBe(c.toDate);
});

test("설정: 브리핑 시각과 요일이 남는다", async ({ app: page }) => {
  await page.goto(`${server.origin}/settings`);
  await page.getByLabel("아침 브리핑 시각").fill("07:30");
  await saves(page, "saveDashboardSettings", () => page.getByLabel("아침 브리핑 시각").blur());
  await saves(page, "saveDashboardSettings", () => page.getByRole("button", { name: "토", exact: true }).click());
  await expect(page.getByText("저장했어요")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("아침 브리핑 시각")).toHaveValue("07:30");
  await expect(page.getByRole("button", { name: "토", exact: true })).toHaveAttribute("aria-pressed", "true");
  // 화면 주석 도구는 개발할 때만
  expect(await page.locator("[data-feedback-toolbar], [class*=agentation]").count()).toBe(0);
});

test.describe("폰", () => {
  test.use({ viewport: { width: 393, height: 759 }, hasTouch: true, isMobile: true });

  test("위키: 문단을 누르면 주석 버튼이 나오고, 시트에서 쓴 주석이 남는다", async ({ app: page }) => {
    await page.goto(`${server.origin}/wiki/ppt-template-rules`);
    const line = page.locator(".prose-wiki li").first();
    const button = line.getByRole("button", { name: /에 주석$/ });
    await expect(button).toHaveCSS("opacity", "0");
    await line.tap({ position: { x: 40, y: 12 } });
    await expect(button).toHaveCSS("opacity", "1");
    await button.tap();
    const sheet = page.getByRole("dialog", { name: "주석" });
    await expect(sheet.getByLabel("주석 내용")).toBeFocused();
    await sheet.getByLabel("주석 내용").fill("폰에서 단 주석");
    await saves(page, "addComment", () => sheet.getByRole("button", { name: "추가", exact: true }).tap());
    await expect(sheet).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("region", { name: "주석" }).getByText("폰에서 단 주석")).toBeVisible();
  });

  test("위키: 목차 시트에서 찾아 다른 문서로 가면 시트가 닫힌다", async ({ app: page }) => {
    await page.goto(`${server.origin}/wiki/ppt-template-rules`);
    await page.getByRole("button", { name: "목차", exact: true }).tap();
    const sheet = page.getByRole("dialog", { name: "위키 목차" });
    await sheet.getByLabel("위키 검색").fill("없는 문서 이름");
    await expect(sheet.getByText("찾는 페이지가 없어요")).toBeVisible();
    await sheet.getByLabel("위키 검색").fill("법인카드");
    await sheet.getByRole("link", { name: /법인카드 사용 규정/ }).tap();
    await expect(page).toHaveURL(`${server.origin}/wiki/${CARD}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("법인카드 사용 규정");
    await expect(sheet).toHaveCount(0);
  });

  test("메모: 빠른 메모 시트에서 쓴 메모가 남고, 지우면 없어진다", async ({ app: page }) => {
    await page.goto(`${server.origin}/wiki`);
    await page.getByRole("button", { name: "빠른 메모" }).tap();
    const sheet = page.getByRole("dialog", { name: "빠른 메모" });
    await sheet.getByLabel("메모").fill("폰에서 쓴 메모");
    await sheet.getByRole("button", { name: "메모", exact: true }).tap();
    await expect(sheet).toHaveCount(0);
    await page.getByRole("link", { name: "보기", exact: true }).tap();
    const memo = page.locator("article").filter({ hasText: "폰에서 쓴 메모" });
    // 시험 서버에는 실행기가 없다
    await expect(memo).toContainText("나중에 정리돼요");
    await saves(page, "deleteMemo", () => memo.getByRole("button", { name: "메모 삭제" }).tap());
    await page.reload();
    await expect(page.getByLabel("메모", { exact: true }).first()).toBeVisible();
    await expect(memo).toHaveCount(0);
  });
});
