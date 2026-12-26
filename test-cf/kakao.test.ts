import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hideSecrets, type KakaoInput } from "@/lib/kakaoRead";
import { waitingAlerts } from "@/lib/kakaoTypes";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import { toAlerts } from "@/runner/kinds/newb-kakao";
import type { Db } from "@/worker/db/client";
import * as s from "@/worker/db/schema";
import type { Env } from "@/worker/env";
import { claimJob, reportJob } from "@/worker/jobs/queue";
import { jobs } from "@/worker/jobs/schema";
import { acceptAlert, rejectAlert, reopenAlert } from "@/worker/services/alerts";
import { retryReport, sendReport, setRoom, syncRooms } from "@/worker/services/kakao";
import { readRooms } from "@/worker/services/kakaoRead";
import { addNote, deleteNote, orderNotes } from "@/worker/services/notes";
import { loadWorkspace } from "@/worker/services/workspace";
import { testDb } from "./d1";
import { fakeBeeper } from "./fake/beeper";

/** 카톡: 등록한 방에만, 한 번만 보내고, 읽은 것은 수락해야 들어가는지 */

let db: Db;
let close: () => Promise<void>;
let beeper: Awaited<ReturnType<typeof fakeBeeper>>;
const ctx = () => ({ db, env: beeper.env as unknown as Env, waitUntil: () => {}, request: null as never, user: async () => null });
const workspace = async () => JSON.parse(await loadWorkspace(db.$client)) as WorkspaceSnapshot;

beforeAll(async () => {
  ({ db, close } = await testDb());
  beeper = await fakeBeeper();
  beeper.chats.push(
    { id: "!a:beeper.local", title: "업무방", type: "group", total: 8 },
    { id: "!b:beeper.local", title: "팀장님", type: "single", total: 2 },
    { id: "!c:beeper.local", title: "행사방", type: "group", total: 5 },
    { id: "!r:beeper.local", title: "공지 채널", type: "group", total: 50, isReadOnly: true },
    { id: "!t:beeper.local", title: "다른 앱", type: "single", total: 2, network: "Telegram" },
  );
});
afterAll(async () => {
  beeper.stop();
  await close();
});
beforeEach(async () => {
  await db.batch([db.delete(s.reports), db.delete(s.rooms), db.delete(s.alerts), db.delete(s.notes), db.delete(s.items), db.delete(s.wikiPages), db.delete(s.kakaoState), db.delete(jobs)]);
  beeper.sent.length = 0;
  for (const k of Object.keys(beeper.reply)) delete beeper.reply[k];
  for (const k of Object.keys(beeper.messages)) delete beeper.messages[k];
  beeper.power(true);
});
const register = async (...ids: string[]) => {
  await syncRooms(ctx());
  for (const id of ids) await setRoom(db, id, { registered: true, readDaily: true });
};
const [A, B, C] = ["!a:beeper.local", "!b:beeper.local", "!c:beeper.local"];

describe("채팅방", () => {
  it("카톡에서 쓸 수 있는 방만 가져오고, 이름이 바뀌면 따라가고, 사라진 등록 방은 표시만 한다", async () => {
    expect(await syncRooms(ctx())).toEqual({ ok: true, added: 0 });
    expect((await workspace()).rooms).toEqual([
      { id: A, name: "업무방", detail: "단체 8명" },
      { id: B, name: "팀장님", detail: "1:1" },
      { id: C, name: "행사방", detail: "단체 5명" },
    ]);
    await setRoom(db, A, { registered: true, readDaily: false });
    const old = beeper.chats.splice(0, 1)[0];
    beeper.chats[0].title = "팀장님(새 폰)";
    beeper.chats.push({ id: "!n:beeper.local", title: "새 방", type: "group", total: 3 });
    expect(await syncRooms(ctx())).toEqual({ ok: true, added: 1 });
    const rooms = (await workspace()).rooms;
    expect(rooms.find((r) => r.id === A)).toMatchObject({ registered: true, missing: true });
    expect(rooms.find((r) => r.id === B)!.name).toBe("팀장님(새 폰)");
    expect(rooms.find((r) => r.name === "새 방")).toMatchObject({ fresh: true });
    beeper.chats.pop();
    beeper.chats[0].title = "팀장님";
    beeper.chats.unshift(old);
    await syncRooms(ctx());
    const back = (await workspace()).rooms;
    expect(back.find((r) => r.id === A)).toEqual({ id: A, name: "업무방", detail: "단체 8명", registered: true });
    expect(back).toHaveLength(3);
  });
  it("Beeper가 꺼져 있으면 방 목록을 건드리지 않고 알린다", async () => {
    await register(A);
    beeper.power(false);
    expect(await syncRooms(ctx())).toMatchObject({ ok: false });
    expect((await workspace()).rooms).toHaveLength(3);
  });
});

describe("보고 보내기", () => {
  it("글자 그대로 한 번씩 나가고, 같은 보고를 동시에 여러 번 불러도 더 나가지 않는다", async () => {
    await register(A, B);
    const text = "[완료 보고]\n1. 가\n   - 나 & <다>";
    const all = await Promise.all(Array.from({ length: 5 }, () => sendReport(ctx(), { id: "r1", text, roomIds: [A, B, A] })));
    // 줄 앞의 빈칸은 카톡에서 지워지지 않게 붙임 빈칸으로 나간다
    const said = text.replace("   -", "\u00a0\u00a0\u00a0-");
    expect(beeper.sent).toEqual([{ room: A, text: said }, { room: B, text: said }]);
    expect(all.some((r) => r.rooms.every((x) => x.state === "sent"))).toBe(true);
    expect((await workspace()).reports).toMatchObject([{ id: "r1", text, rooms: [{ name: "업무방", state: "sent" }, { name: "팀장님", state: "sent" }] }]);
  });
  it("등록하지 않은 방이 하나라도 섞이면 아무 데도 보내지 않는다", async () => {
    await register(A);
    await expect(sendReport(ctx(), { id: "r2", text: "가", roomIds: [A, C] })).rejects.toThrow("보낼 수 없는 방");
    expect(beeper.sent).toEqual([]);
    expect((await workspace()).reports).toEqual([]);
  });
  it("일부만 거절당하면 그 방에만 다시 보낸다. 답을 못 받은 방은 저절로 다시 보내지 않는다", async () => {
    await register(A, B, C);
    beeper.reply[B] = 400;
    beeper.reply[C] = "drop";
    const states = (r: { rooms: { state: string }[] } | null) => r!.rooms.map((x) => x.state);
    expect(states(await sendReport(ctx(), { id: "r3", text: "가", roomIds: [A, B, C] }))).toEqual(["sent", "failed", "unknown"]);
    delete beeper.reply[B];
    const [one, two] = await Promise.all([retryReport(ctx(), "r3"), retryReport(ctx(), "r3")]);
    expect([states(one), states(two)]).toContainEqual(["sent", "sent", "unknown"]);
    expect(beeper.sent.map((x) => x.room)).toEqual([A, C, B]);
  });
  it("Beeper가 꺼져 있으면 '못 보냄'이고, 켠 뒤 다시 보낼 수 있다", async () => {
    await register(A);
    beeper.power(false);
    expect((await sendReport(ctx(), { id: "r4", text: "가", roomIds: [A] })).rooms[0]).toMatchObject({ state: "failed", error: expect.stringContaining("Beeper") });
    beeper.power(true);
    expect((await retryReport(ctx(), "r4"))!.rooms[0].state).toBe("sent");
    expect(beeper.sent).toHaveLength(1);
  });
});

const NOW = Date.now();
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const takeJob = async () => JSON.parse((await claimJob(db, { kinds: { "newb.kakao": 60 }, state: "ok", loginExpiresAt: null }))!) as { id: string; claim: string; input: KakaoInput };

describe("읽기", () => {
  it("비밀번호, 인증번호, 주민번호, 카드번호를 가리고 보통 글은 그대로 둔다", () => {
    for (const [from, to] of [
      ["와이파이 비번 abcd1234!", "와이파이 비번 (가림)"],
      ["아이디 hong 비밀번호: Qw!e93 입니다", "아이디 hong 비밀번호: (가림) 입니다"],
      ["비밀번호:\nQw!e93\n확인해 주세요", "비밀번호:\n(가림)\n확인해 주세요"],
      ["인증번호는 482913", "인증번호는 (가림)"],
      ["900101-1234567", "(가림)"],
      ["1234-5678-1234-5678로 결제", "(가림)로 결제"],
    ])
      expect(hideSecrets(from)).toBe(to);
    for (const same of ["비밀번호 바꾸는 날이에요", "목요일 3시 2층 회의실", "보고서 12월 24일까지 부탁해요", "문의 010 번으로"]) expect(hideSecrets(same)).toBe(same);
  });

  it("새 글만 오래된 것부터 넘기고, 정리가 끝나야 읽은 자리가 옮겨진다", async () => {
    await register(A);
    beeper.messages[A] = [{ id: "old", timestamp: ago(3000), text: "그저께 글" }, ...Array.from({ length: 30 }, (_, i) => ({ id: `m${i}`, senderName: "총무팀 김", timestamp: ago(60 - i), text: `글 ${i}` })), { id: "gone", timestamp: ago(1), text: "지운 글", isDeleted: true }];
    expect(await readRooms(ctx())).toEqual({ ok: true, count: 30 });
    expect((await workspace()).kakao).toMatchObject({ readCount: 30, reading: true });
    let job = await takeJob();
    expect(job.input.rooms[0].messages.map((m) => m.id)).toEqual(Array.from({ length: 30 }, (_, i) => `m${i}`));
    // 읽는 동안 또 눌러도 두 번 맡기지 않는다
    await readRooms(ctx());
    await reportJob(db, job.id, { claim: job.claim, result: [] }, 2);
    expect((await workspace()).kakao.reading).toBe(false);
    expect((await db.select().from(jobs)).every((j) => !j.input.includes("글 3"))).toBe(true);

    expect(await readRooms(ctx())).toEqual({ ok: true, count: 0 });
    beeper.messages[A].push({ id: "new", timestamp: ago(0), text: "새 글" });
    expect(await readRooms(ctx())).toEqual({ ok: true, count: 1 });
    job = await takeJob();
    expect(job.input.rooms[0].messages.map((m) => m.id)).toEqual(["new"]);
  });

  it("매일 읽을 방이 없거나 꺼져 있으면 까닭을 알린다", async () => {
    expect(await readRooms(ctx())).toMatchObject({ ok: false });
    await register(A);
    beeper.power(false);
    expect(await readRooms(ctx())).toMatchObject({ ok: false });
    expect((await workspace()).kakao.readError).toContain("Beeper");
  });

  it("원문은 받은 글에서 붙이고, 틀린 번호·내 글·없는 날짜·모르는 일정은 버린다", () => {
    const m = (id: string, text: string, mine = false) => ({ id, at: "2026-12-21T15:20", name: "김철수", mine, text });
    const input: KakaoInput = {
      today: "2026-12-22",
      rooms: [{ id: A, name: "업무방", readTo: "1", messages: [m("x", "재고 조사표 목요일까지 보내 주세요"), m("y", "제가 할게요", true), m("z", "미팅 3시로 밀렸어요")] }],
      events: [{ id: "e1", title: "거래처 미팅", start: "2026-12-24T14:00", end: "2026-12-24T15:00" }],
      tasks: [], notes: [], pages: [{ slug: "room", title: "회의실", summary: "" }],
    };
    const task = { m: 1, by: "총무팀", title: "재고 조사표 내기", start: null, end: "2026-12-24", priority: "high" as const };
    const found = toAlerts(
      {
        notes: [{ m: 9, by: "", text: "없는 번호" }, { m: 2, by: "", text: "내 글" }],
        tasks: [task, { ...task, title: "하나 더", end: "2026-02-31", by: "김철수님" }],
        events: [{ m: 1, by: "총무팀", title: "모임", date: "2026-13-01", time: null, endTime: null, place: null }],
        moves: [{ m: 3, by: "선임님", eventId: "e1", date: null, time: "15:00", endTime: null }, { m: 3, by: "선임님", eventId: "e9", date: null, time: "15:00", endTime: null }],
        wiki: [{ m: 1, by: "총무팀", slug: "없음", line: "규칙" }],
      },
      input,
    );
    expect(found.map((f) => [f.source, f.by, f.quote.slice(0, 5)])).toEqual([["x:task:0", "총무팀", "재고 조사"], ["x:task:1", "업무방", "재고 조사"], ["z:move:0", "선임님", "미팅 3시"], ["x:wiki:0", "총무팀", "재고 조사"]]);
    expect(found[0].proposal).toEqual({ kind: "task", title: "재고 조사표 내기", start: "2026-12-21", end: "2026-12-24", priority: "high" });
    expect(found[1].proposal).toMatchObject({ start: null, end: null });
    expect(found[2].proposal).toEqual({ kind: "move", title: "거래처 미팅", itemId: "e1", date: "2026-12-24", time: "15:00", endTime: undefined });
    expect(found[3].proposal).toMatchObject({ slug: undefined });
  });
});

describe("알림", () => {
  const said = { quote: "원문", by: "총무팀", room: "업무방", saidAt: "2026-12-21T15:20" };
  const arrive = async (...proposals: object[]) => {
    await register(A);
    (beeper.messages[A] ??= []).push({ id: "m", timestamp: ago(1), text: "글" });
    await readRooms(ctx());
    const job = await takeJob();
    const result = proposals.map((proposal, i) => ({ ...said, source: `m:${i}`, proposal }));
    await reportJob(db, job.id, { claim: job.claim, result }, 100);
    return (await workspace()).alerts;
  };
  const byKind = (list: Awaited<ReturnType<typeof arrive>>, kind: string) => list.find((a) => a.proposal.kind === kind)!;

  it("명심할 말만 바로 노트에 오르고, 나머지는 수락해야 한 번만 들어간다. 같은 글은 다시 오지 않는다", async () => {
    await db.insert(s.items).values({ id: "e1", title: "거래처 미팅", kind: "event", startAt: "2026-12-24 14:00:00", endAt: "2026-12-24 15:30:00", createdOn: "2026-12-01", description: "있던 글" });
    await db.insert(s.wikiPages).values({ slug: "room", title: "회의실 예약", category: "가", summary: "", body: "처음 글", createdOn: "2026-12-01", updatedOn: "2026-12-01" });
    const proposals = [
      { kind: "note", noteId: "", title: "퇴근할 때 불을 끈다" },
      { kind: "task", title: "재고 조사표", start: "2026-12-21", end: null, priority: "high" },
      { kind: "event", title: "계획 회의", date: "2026-12-29", time: "14:00", endTime: "15:00", place: "2층" },
      { kind: "move", title: "거래처 미팅", itemId: "e1", date: "2026-12-24", time: "15:00" },
      { kind: "wiki", title: "3층은 공사 중", slug: "room" },
      { kind: "wiki", title: "새로 안 것" },
    ];
    const list = await arrive(...proposals);
    // '날짜 모름'은 null 그대로 화면까지 간다
    expect(byKind(list, "task").proposal).toEqual(proposals[1]);
    let ws = await workspace();
    expect(ws.notes).toMatchObject([{ text: "퇴근할 때 불을 끈다", claude: true, by: "총무팀", quote: "원문", at: "2026-12-21" }]);
    expect(waitingAlerts(ws.alerts)).toBe(6);
    expect(ws.items).toHaveLength(1);

    const tries = await Promise.allSettled(Array.from({ length: 4 }, () => acceptAlert(db, byKind(list, "task").id)));
    expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
    await acceptAlert(db, byKind(list, "event").id);
    await acceptAlert(db, byKind(list, "move").id);
    for (const a of list.filter((x) => x.proposal.kind === "wiki")) await acceptAlert(db, a.id);
    ws = await workspace();
    expect(ws.items.filter((i) => i.title === "재고 조사표")).toMatchObject([{ kind: "task", start: "2026-12-21T00:00", end: null, priority: "high", status: "todo", description: "카톡 · 총무팀 · 12/21 15:20\n“원문”" }]);
    expect(ws.items.find((i) => i.title === "계획 회의")).toMatchObject({ kind: "event", start: "2026-12-29T14:00", end: "2026-12-29T15:00", location: "2층" });
    expect(ws.items.find((i) => i.id === "e1")).toMatchObject({ start: "2026-12-24T15:00", end: "2026-12-24T16:30", description: "있던 글\n\n카톡 · 총무팀 · 12/21 15:20\n“원문”" });
    expect(ws.wiki.pages.find((p) => p.slug === "room")!.body).toBe("처음 글\n\n## 알려준 내용\n- 3층은 공사 중");
    expect(ws.wiki.pages.find((p) => p.title === "새로 안 것")).toMatchObject({ category: "새로 알게 된 것", body: "- 새로 안 것" });
    expect(waitingAlerts(ws.alerts)).toBe(1);

    await deleteNote(db, ws.notes[0].id);
    await arrive(...proposals);
    ws = await workspace();
    expect([ws.alerts.length, ws.notes.length]).toEqual([6, 0]);
  });

  it("거절한 것은 다시 볼 수 있고, 지운 일정은 바꾸지 못한다", async () => {
    const [a] = await arrive({ kind: "move", title: "없는 일정", itemId: "zz", date: "2026-12-24", time: "15:00" });
    await expect(acceptAlert(db, a.id)).rejects.toMatchObject({ status: 409 });
    await rejectAlert(db, a.id);
    expect((await workspace()).alerts[0].state).toBe("rejected");
    await expect(acceptAlert(db, a.id)).rejects.toMatchObject({ status: 409 });
    await reopenAlert(db, a.id);
    expect((await workspace()).alerts[0].state).toBe("new");
  });
});

it("노트: 새것이 위에 오고, 끌어서 정한 순서가 남는다", async () => {
  for (const id of ["a", "b", "c"]) await addNote(db, { id, text: id, at: "2026-12-22" });
  const order = async () => (await workspace()).notes.map((n) => n.id).join("");
  expect(await order()).toBe("cba");
  await orderNotes(db, ["b", "c", "a"]);
  expect(await order()).toBe("bca");
  await addNote(db, { id: "d", text: "d", at: "2026-12-22" });
  expect(await order()).toBe("dbca");
});
