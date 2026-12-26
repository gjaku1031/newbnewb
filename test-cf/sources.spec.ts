import { readFileSync } from "node:fs";
import { expect, test as base, type Page } from "@playwright/test";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import { settled } from "./layers";
import { addVirtualAuthenticator } from "./passkey";
import { bomb, cp949, docx, endless, hwp, hwpParagraphs, hwpx, pptx, xlsx } from "./files";
import { startServer, type Server } from "./server";

/** 문서 올리기(글자만)와 위키 내보내기 — 브라우저에서 파일을 고르고, 저장되고, 새로고침해도 남는지 */

const SHOTS = process.env.SHOTS_DIR ?? "test-results/cf/shots";
let server: Server;
const test = base.extend<{ app: Page }>({
  /** 로그인한 위키 화면. 시험이 끝났을 때 잡지 못한 화면 오류가 없어야 한다 (일부러 실패시키는 시험이 있어 콘솔은 보지 않는다) */
  app: async ({ page }, run) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await addVirtualAuthenticator(page);
    await page.goto(`${server.origin}/?invite=${server.invite()}`);
    await page.getByRole("button", { name: "이 기기에 Passkey 만들기" }).click();
    await expect(page.getByRole("link", { name: "설정" }).first()).toBeVisible();
    await page.goto(`${server.origin}/wiki`);
    await run(page);
    expect(errors).toEqual([]);
  },
});

test.beforeAll(async () => void (server = await startServer(8796, { seed: 1 })));
test.afterAll(() => server?.stop());

const workspace = async (page: Page) => (await (await page.request.get(`${server.origin}/api/workspace`)).json()) as WorkspaceSnapshot;
const dialog = (page: Page) => page.getByRole("dialog", { name: "위키에 문서 추가" });
const row = (page: Page, name: string) => dialog(page).getByRole("listitem").filter({ hasText: name });
const choose = (page: Page, files: Record<string, Uint8Array>) =>
  dialog(page).locator("input[type=file]").setInputFiles(Object.entries(files).map(([name, b]) => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from(b) })));
const open = (page: Page) => page.getByRole("button", { name: "문서 추가" }).click();

test("형식마다 글자를 뽑아 저장하고, 새로고침 뒤에도 보이고 내려받을 수 있다", async ({ app: page }) => {
  const files: Record<string, [Uint8Array, string]> = {
    "법인카드 규정.docx": [docx("1회 50만원 초과", "사전 품의"), "1회 50만원 초과\n사전 품의"],
    "경비표.xlsx": [xlsx(), "## 경비\n접대비 | 100000"],
    "분기 보고.pptx": [pptx(), "## 슬라이드 1\n분기 보고"],
    "주간보고.hwpx": [hwpx(), "주간보고 양식"],
    "접대비.hwp": [hwp(hwpParagraphs("접대비 1인당 10만원")), "접대비 1인당 10만원"],
    "메모장.txt": [cp949(), "안녕"],
    "정리.md": [Buffer.from("# 제목\n본문"), "# 제목\n본문"],
  };
  await open(page);
  await choose(page, Object.fromEntries(Object.entries(files).map(([name, [b]]) => [name, b])));
  for (const [name, [, text]] of Object.entries(files)) await expect(row(page, name)).toContainText(`글자 ${text.length}자`);
  await page.screenshot({ path: `${SHOTS}/13-문서-고른-뒤.png` });
  await dialog(page).getByRole("button", { name: /^자료 종류/ }).click();
  await page.getByRole("option", { name: "동료 조언" }).click();
  await dialog(page).getByRole("button", { name: "7개 저장" }).click();
  await expect(dialog(page)).toContainText("문서 7개를 저장했어요");
  await expect(dialog(page)).toContainText("Claude가 읽고 위키로 정리하고 있어요");
  await page.screenshot({ path: `${SHOTS}/14-문서-저장-뒤.png` });
  await dialog(page).getByRole("button", { name: "닫기" }).last().click();

  await settled(page, false);
  await page.reload();
  const saved = (await workspace(page)).wiki.sources;
  for (const [name, [, text]] of Object.entries(files)) {
    const title = name.replace(/\.\w+$/, "");
    expect(saved.find((s) => s.title === title)).toMatchObject({ type: "peer_advice", hasText: true, wiki: { status: "processing" } });
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: title, exact: true }).click();
    expect(readFileSync(await (await download).path(), "utf8")).toBe(text);
  }
  await expect(page.getByText("Claude가 위키로 정리하는 중")).toHaveCount(7);
  await page.getByText("Claude가 위키로 정리하는 중").last().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/15-문서-새로고침-뒤.png` });
});

test("못 올리는 파일은 까닭을 보여 주고, 저장된 것처럼 보이지 않는다", async ({ app: page }) => {
  const before = (await workspace(page)).wiki.sources.length;
  await open(page);
  const reasons: Record<string, [Uint8Array, string]> = {
    "매뉴얼.pdf": [Buffer.from("%PDF-1.7"), "PDF는 아직 올릴 수 없어요"],
    "조직도.png": [new Uint8Array(10), "이미지는 아직 올릴 수 없어요"],
    "깨진.docx": [new Uint8Array([1, 2, 3]), "파일이 깨졌거나"],
    "배포용.hwp": [hwp(hwpParagraphs("x"), 5), "배포용"],
    "큰 파일.txt": [new Uint8Array(30 * 1024 * 1024 + 1), "최대 30MB"],
    "폭탄.docx": [bomb(), "압축을 풀면 너무 커서"],
  };
  await choose(page, Object.fromEntries(Object.entries(reasons).map(([name, [b]]) => [name, b])));
  for (const [name, [, reason]] of Object.entries(reasons)) await expect(row(page, name)).toContainText(reason, { timeout: 30_000 });
  await expect(dialog(page).getByRole("button", { name: "저장", exact: true })).toBeDisabled();
  await page.screenshot({ path: `${SHOTS}/16-못-올리는-파일.png` });

  // 멀쩡한 파일과 섞여 있으면 멀쩡한 것만 저장하고, 나머지는 저장하지 않았다고 남긴다
  await choose(page, { "같이 올린 것.docx": docx("본문") });
  await dialog(page).getByRole("button", { name: "저장", exact: true }).click();
  await expect(dialog(page)).toContainText("문서 1개를 저장했어요");
  await expect(dialog(page)).toContainText("저장하지 않은 파일");
  await expect(row(page, "매뉴얼.pdf")).toContainText("PDF는 아직");
  expect((await workspace(page)).wiki.sources).toHaveLength(before + 1);
});

/** 4만 번째 칸마다 두 칸짜리 글자가 걸리게 */
const TEXT = `${"가".repeat(39_999)}😀`.repeat(8).slice(0, 310_000);

test("글자가 너무 많으면 앞부분만 저장한다고 먼저 알리고, 저장한 뒤에도 보인다", async ({ app: page }) => {
  await open(page);
  await choose(page, { "두꺼운 매뉴얼.txt": Buffer.from(TEXT) });
  await expect(row(page, "두꺼운 매뉴얼.txt")).toContainText("앞 300,000자만 저장돼요 (전체 310,000자)");
  await page.screenshot({ path: `${SHOTS}/17-글자가-많은-파일.png` });
  await dialog(page).getByRole("button", { name: "저장", exact: true }).click();
  await expect(dialog(page)).toContainText("문서 1개를 저장했어요");
  await page.reload();
  await expect(page.getByText("앞 30만 자만 저장했어요 (전체 310,000자)")).toBeVisible();
  const { id } = (await workspace(page)).wiki.sources.find((s) => s.title === "두꺼운 매뉴얼")!;
  const text = await (await page.request.get(`${server.origin}/api/sources/${id}/text`)).text();
  // 조각의 경계(4만 자)마다 이모지가 걸쳐 있어도 그대로
  expect(text.slice(0, 300_000)).toBe(TEXT.slice(0, 300_000));
  expect(text).toContain("여기까지만 저장함");
});

test("읽는 데 끝이 없는 파일이어도 화면은 움직이고, 1분이 지나면 멈춘다", async ({ app: page }) => {
  await page.clock.install();
  await page.reload();
  await open(page);
  await choose(page, { "끝없는.docx": endless(), "다음.docx": docx("차례를 기다림") });
  await expect(row(page, "끝없는.docx")).toContainText("글자를 읽는 중");
  // 읽는 동안에도 누르면 바로 반응한다
  const started = Date.now();
  await dialog(page).getByRole("button", { name: /^자료 종류/ }).click();
  await page.getByRole("option", { name: "메모", exact: true }).click();
  expect(Date.now() - started).toBeLessThan(2_000);
  await new Promise((r) => setTimeout(r, 2_000));
  await expect(row(page, "끝없는.docx")).toContainText("글자를 읽는 중");
  await page.clock.fastForward(61_000);
  await expect(row(page, "끝없는.docx")).toContainText("너무 오래 걸려 멈췄어요");
  await expect(row(page, "다음.docx")).toContainText("글자 7자");
});

test("저장이 실패하면 알리고, 다시 누르면 하나만 남는다", async ({ app: page }) => {
  // 서버는 저장했는데 응답이 끊긴 경우
  await page.route("**/api/rpc/addSource", async (r) => {
    await r.fetch();
    await r.abort();
  });
  await open(page);
  await choose(page, { "끊긴 문서.docx": docx("본문") });
  await dialog(page).getByRole("button", { name: "저장", exact: true }).click();
  await expect(row(page, "끊긴 문서.docx")).toContainText("저장하지 못했어요");
  await expect(dialog(page)).not.toContainText("저장했어요");
  await page.unroute("**/api/rpc/addSource");
  await dialog(page).getByRole("button", { name: "저장", exact: true }).click();
  await expect(dialog(page)).toContainText("문서 1개를 저장했어요");
  expect((await workspace(page)).wiki.sources.filter((s) => s.title === "끊긴 문서")).toHaveLength(1);
});
