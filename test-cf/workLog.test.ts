import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import form from "@/components/worklog/form.json";
import type { Item } from "@/lib/types";
import { draftByRule, guessState, toPapers, waitingOf, type LogEntry, type WorkLogDay } from "@/lib/workLog";
import { toBase64, workLogFile } from "@/lib/workLogFile";
import { newbWorklog } from "@/runner/kinds/newb-worklog";
import type { Db } from "@/worker/db/client";
import * as s from "@/worker/db/schema";
import type { Env } from "@/worker/env";
import { literal } from "@/worker/beeper";
import { claimJob } from "@/worker/jobs/queue";
import { jobs } from "@/worker/jobs/schema";
import { askDraft } from "@/worker/services/drafts";
import { writeItem } from "@/worker/services/items";
import { syncRooms } from "@/worker/services/kakao";
import { deleteEntry, loadDay, orderEntries, saveEntry, saveWriter, sendWorkLog } from "@/worker/services/workLog";
import { DraftInput, LogEntryInput, LogSendInput } from "@/worker/validation";
import { testDb } from "./d1";
import { fakeBeeper } from "./fake/beeper";

/** 업무일지: 기록 → 양식 → 나와의 채팅으로만, 한 번만 */

let db: Db;
let close: () => Promise<void>;
let beeper: Awaited<ReturnType<typeof fakeBeeper>>;
const [ME, BOSS] = ["!me:beeper.local", "!boss:beeper.local"];
const DAY = "2026-12-23";
const ctx = () => ({ db, env: beeper.env as unknown as Env, waitUntil: () => {}, request: null as never, user: async () => null });
const day = async (d = DAY) => JSON.parse(await loadDay(db, d)) as WorkLogDay;
const entry = (id: string, start: number, text: string, state: LogEntry["state"] = "done"): LogEntry => ({ id, start, end: start + 60, text, state });
const A = entry("a", 540, "강사 모집 공고문 작성\n보고사항 반영해 수정");
const B = entry("b", 660, "경로식당 배식 <지원> & 정리", "doing");
const C = entry("c", 780, "주간 회의 참석", "plan");

beforeAll(async () => {
  ({ db, close } = await testDb());
  beeper = await fakeBeeper();
});
afterAll(async () => {
  beeper.stop();
  await close();
});
beforeEach(async () => {
  await db.batch([db.delete(s.workLogEntries), db.delete(s.workLogSends), db.delete(s.workLogProfile), db.delete(s.items), db.delete(s.drafts), db.delete(jobs)]);
  beeper.chats.splice(0, 9, { id: BOSS, title: "팀장님", type: "single", total: 2 }, { id: ME, title: "@me:beeper.com", type: "single", total: 1 }, { id: "!one:beeper.local", title: "혼자 남은 단체방", type: "group", total: 1 });
  beeper.sent.length = 0;
  for (const k of Object.keys(beeper.reply)) delete beeper.reply[k];
  beeper.power(true);
});

describe("기록", () => {
  it("적은 순서가 아니라 정한 순서로 나오고, 나중에 적은 것은 뒤에 붙는다", async () => {
    for (const e of [B, A]) await saveEntry(db, DAY, e);
    expect((await day()).entries).toEqual([A, B]);
    await orderEntries(db, ["b", "a"]);
    await saveEntry(db, DAY, C);
    await saveEntry(db, DAY, { ...B, text: "배식 지원" });
    expect((await day()).entries.map((e) => e.id)).toEqual(["b", "a", "c"]);
    await deleteEntry(db, "a");
    expect((await day()).entries).toEqual([{ ...B, text: "배식 지원" }, C]);
    expect(await day("2026-12-24")).toEqual({ entries: [], last: DAY, sentAt: null, writer: "", logo: null });
  });
  it("10분 칸을 벗어난 시각과 거꾸로 된 시각은 받지 않는다", () => {
    expect(LogEntryInput.safeParse(A).success).toBe(true);
    for (const bad of [{ start: 545 }, { start: 600, end: 600 }, { start: 410 }, { end: 1330 }, { text: " " }, { state: "review" }]) expect(LogEntryInput.safeParse({ ...A, ...bad }).success, JSON.stringify(bad)).toBe(false);
  });
  it("상태는 시각을 보고 미리 고른다", () => {
    const now = `${DAY}T10:30`;
    expect([guessState(DAY, now, 540, 600), guessState(DAY, now, 600, 660), guessState(DAY, now, 660, 720), guessState("2026-12-22", now, 660, 720), guessState("2026-12-24", now, 540, 600)]).toEqual(["done", "doing", "plan", "done", "plan"]);
  });
});

const task = (id: string, title: string, part: Partial<Item> = {}): Item => ({ id, title, kind: "task", start: null, end: null, allDay: true, priority: "mid", status: "todo", tags: [], subItems: [], wikiRefs: [], createdAt: "2026-12-01", ...part });
const ITEMS = [
  task("t1", "중간 일"),
  task("t2", "하는 중인 일", { status: "doing", priority: "high" }),
  task("t3", "급한 일", { priority: "high", end: "2026-12-24T23:59" }),
  task("t4", "더 급한 일", { priority: "high", end: "2026-12-23T23:59" }),
  task("t5", "다음 달에 시작하는 일", { priority: "high", start: "2027-01-20T00:00", end: "2027-01-22T23:59" }),
  task("t6", "낮은 일", { priority: "low", end: "2026-12-23T23:59" }),
];

describe("양식으로 나누기", () => {
  it("차일업무 후보는 칸반의 대기뿐이고, 화면과 서버의 순서가 같다", async () => {
    for (const i of ITEMS) await db.batch(writeItem(db, i) as never);
    const input = DraftInput.parse({ kind: "newb.worklog", id: "d1", input: { day: DAY, entries: [A, B, C] } });
    await askDraft(db, input.kind, input.id, input.input);
    const job = JSON.parse((await claimJob(db, { state: "ok", loginExpiresAt: null, kinds: { "newb.worklog": 150 } }))!) as { input: Parameters<typeof newbWorklog.prompt>[0] };
    const given = job.input;
    expect(given.waiting.map((w) => w.title)).toEqual(["더 급한 일", "급한 일", "다음 달에 시작하는 일", "중간 일", "낮은 일"]);
    expect(given.waiting).toEqual(waitingOf(ITEMS));
    expect(draftByRule(given, DAY).next).toEqual(["더 급한 일", "급한 일", "중간 일", "낮은 일"]);
  });
  it("Claude가 고른 번호만 차일업무가 되고, 개수가 틀린 칸은 적은 글로 채운다", () => {
    const input = { day: DAY, entries: [A, B, C], waiting: waitingOf(ITEMS) };
    const draft = newbWorklog.finish!({ groups: [{ title: "1. [교육문화 관련]", items: [{ text: "강사 모집", sub: [" 공고문 작성 "] }, { text: " ", sub: [] }] }, { title: "빈 묶음", items: [] }], today: ["하나"], rows: [{ n: 1, text: "공고문 작성" }, { n: 9, text: "없는 업무" }], review: [], next: [2, 2, 99, 0, 1] }, input);
    expect(draft).toEqual({
      groups: [{ title: "교육문화 관련", items: [{ text: "강사 모집", sub: ["공고문 작성"] }] }],
      today: ["강사 모집 공고문 작성", "경로식당 배식 <지원> & 정리", "주간 회의 참석"],
      rows: ["공고문 작성", "경로식당 배식 <지원> & 정리", "주간 회의 참석"],
      review: ["강사 모집 공고문 작성을 완료함.", "경로식당 배식 <지원> & 정리는 진행 중임."],
      next: ["급한 일", "더 급한 일"],
    });
  });
  it("과 업무일지 글은 실제로 쓰는 모양이다", () => {
    const papers = toPapers([B, A, C], draftByRule({ entries: [B, A, C], waiting: [] }, DAY));
    expect(papers.team).toBe("1. [경로식당 관련]\n- 경로식당 배식 <지원> & 정리 진행 중\n2. [교육문화 관련]\n- 강사 모집 공고문 작성\n     → 보고사항 반영해 수정\n3. [기타 업무]\n- 주간 회의 참석 예정");
    // 당일 업무는 중요한 순서, 시간별 내용은 시간 순서
    expect(papers.today).toBe("1. 경로식당 배식 <지원> & 정리\n2. 강사 모집 공고문 작성\n3. 주간 회의 참석");
    expect(papers.rows).toEqual([{ time: "09:00~10:00", text: "강사 모집 공고문 작성 (완료)" }, { time: "11:00~12:00", text: "경로식당 배식 <지원> & 정리 (진행중)" }, { time: "13:00~14:00", text: "주간 회의 참석 (예정)" }]);
  });
});

const papers = toPapers([A, B, C], draftByRule({ entries: [A, B, C], waiting: waitingOf(ITEMS) }, DAY));
const file = () => ({ name: "261223 일일업무일지.hwpx", content: toBase64(workLogFile(form, { day: DAY, writer: "홍길동 사회복지사", logo: null, papers })) });

describe("한글 파일", () => {
  it("hwpx 모양을 지키고, 번호와 줄표 없이 그날 내용이 들어간다", () => {
    const zip = workLogFile(form, { day: DAY, writer: "홍길동 <사회복지사>", logo: btoa("2x"), papers });
    // 첫 파일은 압축하지 않은 mimetype이어야 한글이 연다
    expect(strFromU8(zip.subarray(30, 38))).toBe("mimetype");
    expect(zip[8] | (zip[9] << 8)).toBe(0);
    const files = unzipSync(zip);
    expect(strFromU8(files.mimetype)).toBe("application/hwp+zip");
    expect(strFromU8(files[form.logo])).toBe("2x");
    const section = strFromU8(files["Contents/section0.xml"]);
    expect(section).not.toMatch(/\{\{|@@|undefined/);
    const said = [...section.matchAll(/<hp:t>([^<]*)<\/hp:t>/g)].map((m) => m[1].trim());
    expect(said).toEqual(expect.arrayContaining(["2026년  12월   23일   수요일", "홍길동 &lt;사회복지사&gt;", "강사 모집 공고문 작성", "09:00~10:00", "경로식당 배식 &lt;지원&gt; &amp; 정리 (진행중)", "더 급한 일"]));
    expect(said.filter((t) => /^(-|\d+\.)/.test(t))).toEqual([]);
    expect(Number(/rowCnt="(\d+)"/.exec(section)![1])).toBe(13);
  });
  it("공개 저장소에 두는 틀에는 이름과 기관 그림이 없다", () => {
    expect(form.section).toContain("{{WRITER}}");
    expect(form.bins["BinData/image1.gif"].length).toBeLessThan(100);
  });
});

describe("나와의 채팅으로 보내기", () => {
  // 압축 파일에는 만든 시각이 들어간다. 다시 만들면 달라질 수 있어 하나로 견준다
  const paper = file();
  const send = (id = "w1") => sendWorkLog(ctx(), LogSendInput.parse({ id, day: DAY, text: papers.team, file: paper }));
  it("번호와 줄표, 들여쓰기가 마크다운으로 바뀌지 않게 보낸다", () => {
    expect(literal("1. [가] 09:00~10:00\n- 나_다 *라*\n   → 마 - 바 2.5")).toBe("1\\. \\[가\\] 09:00\\~10:00\n\\- 나\\_다 \\*라\\*\n\u00a0\u00a0\u00a0→ 마 - 바 2.5");
  });
  it("나 혼자 있는 방에만 글과 파일을 한 번씩 보낸다", async () => {
    expect(await send()).toEqual({ id: "w1", text: "sent", file: "sent" });
    expect(beeper.sent).toEqual([{ room: ME, text: papers.team.replace("     →", "\u00a0\u00a0\u00a0\u00a0\u00a0→") }, { room: ME, file: paper }]);
    expect(await send()).toMatchObject({ text: "sent", file: "sent" });
    expect(beeper.sent).toHaveLength(2);
    expect((await day()).sentAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
  });
  it("두 번 동시에 눌러도 한 번만 나간다", async () => {
    await Promise.all([send(), send(), send()]);
    expect(beeper.sent).toHaveLength(2);
  });
  it("파일만 못 보냈으면 다시 누를 때 파일만 나간다", async () => {
    beeper.reply.upload = 500;
    expect(await send()).toMatchObject({ text: "sent", file: "failed", error: "Beeper가 파일을 받지 않았어요." });
    delete beeper.reply.upload;
    expect(await send()).toEqual({ id: "w1", text: "sent", file: "sent" });
    expect(beeper.sent.map((m) => (m.file ? "file" : "text"))).toEqual(["text", "file"]);
  });
  it("나갔는지 모르는 것은 다시 보내지 않는다", async () => {
    beeper.reply[ME] = "drop";
    expect(await send()).toMatchObject({ text: "unknown", file: "unknown" });
    delete beeper.reply[ME];
    expect(await send()).toMatchObject({ text: "unknown", file: "unknown" });
    expect(beeper.sent).toHaveLength(2);
  });
  it("나와의 채팅이 없거나 Beeper가 꺼져 있으면 아무 데도 보내지 않고 까닭을 알린다", async () => {
    beeper.chats.splice(1, 1);
    const none = await send();
    expect(none).toMatchObject({ text: "failed", file: "failed" });
    expect(none.error).toContain("나와의 채팅을 찾지 못했어요");
    beeper.power(false);
    expect((await send("w2")).error).toContain("Beeper에 연결할 수 없어요");
    expect(beeper.sent).toEqual([]);
    expect((await day()).sentAt).toBeNull();
  });
  it("방 목록에서도 나와의 채팅이라는 이름으로 나온다", async () => {
    await db.delete(s.rooms);
    await syncRooms(ctx());
    expect(await db.select({ id: s.rooms.id, name: s.rooms.name }).from(s.rooms).then((r) => r.find((x) => x.id === ME)?.name)).toBe("나와의 채팅");
  });
  it("한글 파일이 아닌 것은 받지 않는다", () => {
    const ok = { id: "w1", day: DAY, text: "글", file: file() };
    expect(LogSendInput.safeParse({ ...ok, file: { ...ok.file, name: "일지.exe" } }).success).toBe(false);
    expect(LogSendInput.safeParse({ ...ok, file: { ...ok.file, content: btoa("zip 아님".slice(0, 3)) } }).success).toBe(false);
  });
  it("담당자는 한 번 적으면 남는다", async () => {
    await saveWriter(db, "홍길동");
    await saveWriter(db, "홍길동 사회복지사");
    expect((await day()).writer).toBe("홍길동 사회복지사");
  });
});
