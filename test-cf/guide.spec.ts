import { expect, test, type Page } from "@playwright/test";
import { readGuide } from "@/lib/guide";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import { fakeChat } from "./fake/chatd";
import { addVirtualAuthenticator } from "./passkey";
import { startServer, type Server } from "./server";

/** 업무 가이드: 채팅으로 위키를 이번 업무에 맞게 채우고, 확정하고, 되돌리고, 마친 뒤 위키에 남긴다 (claude는 가짜) */

const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
let server: Server;
let chat: Awaited<ReturnType<typeof fakeChat>>;

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  chat = await fakeChat();
  server = await startServer(8877, { seed: 1, args: chat.vars });
});
test.afterAll(async () => {
  server?.stop();
  await chat?.close();
});

const workspace = async (page: Page) => (await (await page.request.get(`${server.origin}/api/workspace`)).json()) as WorkspaceSnapshot;
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });
async function open(page: Page, item = "i1") {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await addVirtualAuthenticator(page);
  await page.goto(`${server.origin}/?invite=${server.invite()}`);
  await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
  await expect(page.getByRole("link", { name: "설정" }).first()).toBeVisible();
  await page.goto(`${server.origin}/tasks?item=${item}`);
  const win = page.getByRole("dialog", { name: "업무", exact: true });
  return { win, errors, guide: win.getByRole("region", { name: "업무 가이드" }), talk: win.getByRole("region", { name: "가이드 대화" }), say: win.getByRole("combobox", { name: "에이전트에게 할 말" }) };
}
const BODY = "- **할 일**: 강당 준비\n\n## 1단계. 준비\n\n1. 현수막 신청\n   - 규격 확인\n      - 가로 3m\n2. 선물을 나눠 드린다\n\n> ⚠️ 문을 잠그지 않는다\n\n## 확인할 것\n\n- **질문**: 몇 시까지인가?";
const WIKI = { slug: null, title: "강당 준비", category: "행사", summary: "강당 준비 순서", body: BODY };
const GUIDE = BODY.split("\n\n## 확인할 것")[0].replace("## 1단계", "## 정할 것\n\n- **선물**: 무엇으로 할지\n\n## 1단계");
const pageOf = async (page: Page) => (await workspace(page)).wiki.pages.find((p) => p.title === "강당 준비");
const guideOf = async (page: Page, id: string) => readGuide((await workspace(page)).items.find((i) => i.id === id)!.guide);

test("비어 있으면 버튼 하나로 대화가 시작된다. 답을 버튼으로 고르고, 확정하면 가이드와 위키가 되고, 되돌리면 함께 돌아간다", async ({ page }) => {
  const { win, guide, talk, say, errors } = await open(page);
  await expect(guide).toContainText("아직 없어요");
  await expect(win.getByRole("button", { name: /불러오기|가이드 채우기/ })).toHaveCount(0);
  await shot(page, "g0-빈-가이드");
  // Claude가 같은 업무인지 물으면 버튼으로 답한다
  chat.offerChoices(["같은 업무예요", "참고만 할게요", "다른 업무예요"]);
  await win.getByRole("button", { name: "채팅으로 만들기" }).click();
  const choices = talk.getByRole("group", { name: "고를 답" });
  await expect(choices.getByRole("button")).toHaveCount(3);
  expect(chat.last().text).toBe("이 업무의 가이드를 만들어 주세요.");
  await expect(guide).toBeHidden();
  await expect(say).toBeInViewport({ ratio: 1 });
  await shot(page, "g1-고르기");
  chat.offerChoices(null);
  chat.draft({ guide: "1. 현수막 신청", page: null, wiki: null });
  await choices.getByRole("button", { name: "다른 업무예요" }).click();
  await expect(talk.getByRole("region", { name: "가이드 초안" })).toContainText("현수막 신청");
  await expect(choices).toHaveCount(0);
  expect(chat.last().text).toBe("다른 업무예요");

  // 목록은 이어지고 단계가 바뀌고, Enter로 보낸다
  await say.click();
  await page.keyboard.type("1. 현수막 신청");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("규격 확인");
  await expect(say).toHaveValue("1. 현수막 신청\n   a. 규격 확인");
  chat.draft({ guide: GUIDE, page: null, wiki: WIKI });
  await page.keyboard.press("Enter");
  await expect(talk.getByRole("region", { name: "가이드 초안" }).locator("ol > li > ul > li > ul > li")).toHaveText("가로 3m");
  expect(chat.last().text).toBe("1. 현수막 신청\n   1. 규격 확인");
  // 마지막 초안만 펼쳐 있고, 위키 초안은 접혀 있다
  await expect(talk.getByRole("region", { name: "가이드 초안" })).toHaveCount(1);
  await expect(talk.getByRole("region", { name: "위키 초안" })).toContainText("위키에 새 글을 만들어요");
  await expect(talk.getByRole("region", { name: "위키 초안" }).getByText("몇 시까지인가?")).toBeHidden();
  expect(await pageOf(page)).toBeUndefined();
  await shot(page, "g2-초안");

  // 가이드를 보고 와도 대화와 쓰던 글이 그대로고, 창을 닫았다 열어도 이어진다. 첫마디를 다시 보내지 않는다
  await say.fill("의자도 정리해");
  await win.getByRole("button", { name: "가이드 보기" }).click();
  await expect(guide).toBeVisible();
  await win.getByRole("button", { name: "채팅으로 만들기" }).click();
  await expect(say).toHaveValue("의자도 정리해");
  const asked = chat.calls().length;
  await page.reload();
  await win.getByRole("button", { name: "채팅으로 만들기" }).click();
  await expect(talk.getByRole("region", { name: "가이드 초안" })).toContainText("현수막 신청");
  expect(chat.calls().length).toBe(asked);
  await expect(talk).toContainText("가이드에 넣기 · 위키에 새 글 만들기");
  await talk.getByRole("button", { name: "확정" }).click();
  await expect(guide).toContainText("위키를 새로 만들었어요");
  await expect(guide.locator("ol > li > ul > li > ul > li")).toHaveText("가로 3m");
  await expect(guide.getByRole("note")).toContainText("문을 잠그지 않는다");
  await expect(guide.locator("[data-fresh]")).toHaveText(["정할 것", "선물: 무엇으로 할지"]);
  await shot(page, "g3-가이드");
  expect((await pageOf(page))!.body).toBe(BODY);
  // 저장을 누르지 않고 닫아도 남는다
  await expect.poll(async () => (await guideOf(page, "i1")).text).toBe(GUIDE);

  // 이번에만 맞는 말은 가이드만 바뀐다
  const slug = (await pageOf(page))!.slug;
  await win.getByRole("button", { name: "채팅", exact: true }).click();
  await expect(talk).toContainText("고치거나 더할 것을 적어 주세요");
  chat.draft({ guide: GUIDE.replace("## 정할 것\n\n- **선물**: 무엇으로 할지\n\n", "").replace("선물을", "초코파이를"), page: slug, wiki: null });
  await say.fill("이번 선물은 초코파이");
  await say.press("Enter");
  const draft = talk.getByRole("region", { name: "가이드 초안" });
  await expect(draft.locator("[data-fresh]")).toHaveText(["초코파이를 나눠 드린다"]);
  await expect(draft).toContainText("위키와 다르게 바꾸거나 뺀 줄 1개");
  await expect(talk.getByRole("region", { name: "위키 초안" })).toHaveCount(0);
  expect((chat.last().content as { text: string }[])[0].text).toContain("지금 가이드:\n- **할 일**");
  await expect(say).toBeInViewport({ ratio: 1 });
  await talk.getByRole("button", { name: "확정" }).click();
  await expect(guide).toContainText("초코파이를 나눠 드린다");
  await expect(guide.locator("[data-fresh]")).toHaveText(["초코파이를 나눠 드린다"]);
  expect((await pageOf(page))!.body).toBe(BODY);
  await shot(page, "g4-맞춘-가이드");
  await guide.getByRole("button", { name: "되돌리기" }).click();
  await expect(guide).toContainText("가이드를 되돌렸어요");
  await expect(guide).toContainText("무엇으로 할지");

  // 위키도 고친 것을 되돌리면 함께 돌아간다
  await win.getByRole("button", { name: "채팅", exact: true }).click();
  chat.draft({ guide: GUIDE.replace("현수막 신청", "현수막과 배너 신청"), page: slug, wiki: { ...WIKI, slug, body: BODY.replace("현수막 신청", "현수막과 배너 신청") } });
  await say.fill("배너도 늘 신청해");
  await say.press("Enter");
  await expect(talk.getByRole("region", { name: "위키 초안" })).toContainText("바뀌는 줄 1개");
  await talk.getByRole("button", { name: "확정" }).click();
  await expect(guide).toContainText("위키에도 합쳤어요");
  await expect(guide.locator("[data-fresh]")).toHaveText(["정할 것", "선물: 무엇으로 할지"]);
  await guide.getByRole("button", { name: "되돌리기" }).click();
  await expect(guide).toContainText("위키와 가이드를 되돌렸어요");
  await expect(guide).not.toContainText("배너");
  expect((await pageOf(page))!.body).toBe(BODY);
  await expect.poll(async () => (await guideOf(page, "i1")).text).toBe(GUIDE);
  expect(errors).toEqual([]);
});

test("바탕이 된 위키가 바뀌면 다시 맞추고, 마치면 위키에 기록할지 한 번 묻는다", async ({ page }) => {
  const { win, guide, talk, errors } = await open(page);
  const { slug } = (await pageOf(page))!;
  await expect(guide).toContainText("무엇으로 할지");
  await expect(guide.getByRole("button", { name: "다시 맞추기" })).toHaveCount(0);
  // 다른 곳에서 위키가 바뀌었다
  const { revOf } = await import("@/lib/wikiDraft");
  const now = (await pageOf(page))!;
  const changed = BODY.replace("가로 3m", "가로 4m");
  const res = await page.evaluate(async (d) => (await fetch("/api/rpc/keepWiki", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify([d]) })).status, { ...WIKI, id: "Elsewhere1", slug, rev: revOf(now), body: changed });
  expect(res).toBe(200);
  await page.reload();
  chat.draft({ guide: GUIDE.replace("가로 3m", "가로 4m").replace("선물을", "초코파이를"), page: slug, wiki: null });
  await guide.getByRole("button", { name: "다시 맞추기" }).click();
  await expect(talk.getByRole("region", { name: "가이드 초안" })).toContainText("가로 4m");
  expect(chat.last().text).toContain("위키 글이 바뀌었어요");
  await talk.getByRole("button", { name: "확정" }).click();
  await expect(guide).toContainText("가로 4m");
  await expect(guide.getByRole("button", { name: "다시 맞추기" })).toHaveCount(0);

  // 완료로 저장하면 알림에서 바로 갈 수 있다
  await win.getByRole("group", { name: "상태" }).getByRole("button", { name: "완료" }).click();
  await expect(guide).toContainText("마친 업무예요");
  await win.getByRole("button", { name: "저장" }).click();
  await expect(win).toBeHidden();
  await page.getByRole("link", { name: "기록하기" }).click();
  await expect(guide).toContainText("마친 업무예요");
  await shot(page, "g5-마친-업무");
  const rows = ["12월", "11월", "10월", "9월", "이전"].map((m, i) => `| ${m} | 선물 ${i} |`).join("\n");
  chat.draft({ guide: null, page: null, wiki: { ...WIKI, slug, body: changed.replace("\n\n## 확인할 것", `\n\n## 회차별 기록\n\n| 회차 | 선물 |\n|---|---|\n${rows}\n\n## 확인할 것`) } });
  await guide.getByRole("button", { name: "기록하기" }).click();
  const wiki = talk.getByRole("region", { name: "위키 초안" });
  // 위키만 바뀌면 펼쳐서 보인다. 새로 쓴 줄은 접지 않는다
  await expect(wiki).toContainText("선물 0");
  await expect(wiki).toContainText("선물 4");
  expect((chat.last().content as { text: string }[])[0].text).toContain("상태: 마침");
  await shot(page, "g6-기록");
  await talk.getByRole("button", { name: "확정" }).click();
  await expect(guide).toContainText("위키에도 합쳤어요");
  await expect(guide).toContainText("초코파이를 나눠 드린다");
  await expect(guide).not.toContainText("마친 업무예요");
  await expect.poll(async () => (await guideOf(page, "i1")).recorded).toBe(true);

  // 위키 화면: 최근 셋만 보이고 나머지는 눌러서
  await page.goto(`${server.origin}/wiki/${slug}`);
  const table = page.getByRole("table");
  await expect(table.getByRole("row")).toHaveCount(4);
  await shot(page, "g8-지난-기록");
  await page.getByRole("button", { name: "지난 기록 2개 더 보기" }).click();
  await expect(table.getByRole("row")).toHaveCount(6);
  await page.getByRole("button", { name: "최근 기록만 보기" }).click();
  await expect(table.getByRole("row")).toHaveCount(4);
  expect(errors).toEqual([]);
});

test("모델과 effort: 목록이 늦게 와도 적는 칸이 밀리지 않고, 한 번 받은 뒤에는 열자마자 보인다", async ({ page }) => {
  let release = () => {};
  let hold = new Promise<void>((done) => (release = done));
  await page.route("**/api/claude/guide/options", async (route) => {
    await hold;
    await route.continue();
  });
  const { win, talk, say, errors } = await open(page);
  const model = talk.getByLabel("모델");
  await win.getByRole("button", { name: /^채팅/ }).click();
  await expect(say).toBeVisible();
  await expect(model).toHaveCount(0);
  const before = await say.boundingBox();
  release();
  await expect(model).toHaveValue("big");
  await expect(talk.getByLabel("effort")).toBeVisible();
  expect(await say.boundingBox()).toEqual(before);

  // 다시 열면 새 목록을 기다리는 동안에도 지난번 것이 보인다
  hold = new Promise<void>((done) => (release = done));
  await page.reload();
  await win.getByRole("button", { name: /^채팅/ }).click();
  await expect(say).toBeVisible();
  expect(await model.inputValue()).toBe("big");
  await shot(page, "g7-채팅");
  release();
  expect(errors).toEqual([]);
});

test.describe("폰", () => {
  test.use({ viewport: { width: 393, height: 759 }, hasTouch: true, isMobile: true });
  test("대화가 가이드 칸을 채우고 옆으로 넘치지 않는다", async ({ page }) => {
    const { win, talk, say } = await open(page, "i2");
    await win.getByRole("button", { name: "업무 가이드", exact: true }).tap();
    chat.draft({ guide: GUIDE, page: null, wiki: WIKI });
    await win.getByRole("button", { name: "채팅으로 만들기" }).tap();
    await expect(talk.getByRole("region", { name: "가이드 초안" })).toBeVisible();
    await expect(talk.getByRole("button", { name: "확정" })).toBeInViewport();
    await expect(say).toBeInViewport({ ratio: 1 });
    expect(await win.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await shot(page, "g9-폰-초안");
  });
});
