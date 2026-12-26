import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { withSubItems } from "@/lib/itemStore";
import { seoulToday } from "@/lib/today";
import { edited, isLate, isPast, pastTasks } from "@/lib/items";
import type { Item } from "@/lib/types";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import type { Db } from "@/worker/db/client";
import * as s from "@/worker/db/schema";
import { saveItem } from "@/worker/services/items";
import { loadWorkspace } from "@/worker/services/workspace";
import { ItemInput } from "@/worker/validation";
import { testDb } from "./d1";
import { clear } from "./seed";

const task: Item = { id: "t", title: "작업", kind: "task", start: "2026-12-20T00:00", end: "2026-12-22T23:59", allDay: true, priority: "mid", status: "todo", tags: [], subItems: [], wikiRefs: [], createdAt: "2026-12-20" };
const event: Item = { ...task, id: "e", title: "회의", kind: "event", start: "2026-12-22T10:00", end: null, allDay: undefined, priority: undefined, status: undefined };
const ok = (v: unknown) => ItemInput.safeParse(v).success;
const without = (key: keyof Item) => Object.fromEntries(Object.entries(task).filter(([k]) => k !== key));

describe("들어온 항목", () => {
  it("작업의 날짜는 넣거나 '모름'(null)이어야 하고, 칸이 빠지면 거절한다", () => {
    expect(ok(task)).toBe(true);
    expect(ok({ ...task, start: null, end: null })).toBe(true);
    expect(ok({ ...task, start: null })).toBe(true);
    expect(ok(without("start"))).toBe(false);
    expect(ok(without("end"))).toBe(false);
  });
  it("시작날이 끝날보다 늦거나, 일정에 날짜가 없거나, 옛 값이면 거절한다", () => {
    expect(ok({ ...task, start: "2026-12-23T00:00" })).toBe(false);
    expect(ok({ ...event, start: null })).toBe(false);
    expect(ok(event)).toBe(true);
    expect(ok({ ...task, priority: "P1" })).toBe(false);
    expect(ok({ ...task, status: "waiting" })).toBe(false);
    expect(ok({ ...task, points: 4 })).toBe(false);
  });
  it("작업은 날짜만 남기고, 일정에는 작업의 칸을 남기지 않는다", () => {
    expect(ItemInput.parse({ ...task, start: "2026-12-20T09:30", end: "2026-12-20T08:00", allDay: undefined, priority: undefined })).toMatchObject({ start: "2026-12-20T00:00", end: "2026-12-20T23:59", allDay: true, priority: "mid" });
    expect(ItemInput.parse({ ...event, status: "done", points: 3 })).toMatchObject({ start: "2026-12-22T10:00", status: undefined, points: undefined });
  });
});

describe("규칙", () => {
  const day = "2026-12-23";
  it("끝날이 지나면 늦음이다. 리뷰·완료·모름·일정은 아니다", () => {
    expect(isLate(task, day)).toBe(true);
    expect(isLate({ ...task, status: "doing" }, day)).toBe(true);
    expect(isLate(task, "2026-12-22")).toBe(false);
    for (const i of [{ ...task, status: "review" as const }, { ...task, status: "done" as const }, { ...task, end: null }, event]) expect(isLate(i, day)).toBe(false);
  });
  it("하위 항목을 하나 체크하면 진행, 모두 체크하면 리뷰. 완료로 저절로 가지 않는다", () => {
    const subs = (...done: boolean[]) => done.map((d, i) => ({ id: `s${i}`, title: "x", done: d }));
    const after = (status: Item["status"], ...done: boolean[]) => withSubItems({ ...task, status }, subs(...done)).status;
    expect(after("todo", false, false)).toBe("todo");
    expect(after("todo", true, false)).toBe("doing");
    expect(after("doing", true, true)).toBe("review");
    expect(after("done", true, true)).toBe("done");
    expect(after("review", true, false)).toBe("doing");
    expect(after("done", true, false)).toBe("doing");
    expect(withSubItems({ ...task, status: "review" }, []).status).toBe("review");
  });
});

describe("저장", () => {
  let db: Db;
  let close: () => Promise<void>;
  beforeAll(async () => ({ db, close } = await testDb()));
  afterAll(() => close());
  beforeEach(() => clear(db));
  const read = async (id: string) => (JSON.parse(await loadWorkspace(db.$client)) as WorkspaceSnapshot).items.find((i) => i.id === id)!;

  it("'모름'은 null 그대로 돌아온다 (받은 것을 다시 저장할 수 있다)", async () => {
    await saveItem(db, { ...task, start: null, end: null });
    const got = await read("t");
    expect(got).toMatchObject({ start: null, end: null });
    expect(ok(got)).toBe(true);
    await saveItem(db, event);
    expect(await read("e")).toEqual(JSON.parse(JSON.stringify(event)));
  });
  it("별과 스토리 포인트를 남기고 지운다", async () => {
    await saveItem(db, { ...task, starred: true, points: 5 });
    expect(await read("t")).toMatchObject({ starred: true, points: 5 });
    await saveItem(db, task);
    const got = await read("t");
    expect([got.starred, got.points]).toEqual([undefined, undefined]);
  });
  it("끝낸 날은 처음 완료한 날을 지키고, 되돌리면 지운다", async () => {
    await saveItem(db, { ...task, status: "done" });
    expect((await read("t")).doneOn).toBe(seoulToday());
    await db.update(s.items).set({ doneOn: "2026-12-01" }).where(eq(s.items.id, "t"));
    await saveItem(db, { ...task, status: "done", title: "이름만 고침" });
    expect((await read("t")).doneOn).toBe("2026-12-01");
    await saveItem(db, { ...task, status: "doing" });
    expect((await read("t")).doneOn).toBeUndefined();
  });
});

describe("창에서 저장할 것", () => {
  it("창에서 고친 칸만 넣고, 그사이 다른 기기에서 바꾼 칸은 그대로 둔다", () => {
    const now: Item = { ...task, status: "doing", end: "2026-12-30T23:59" };
    expect(edited(now, task, { ...task, title: "새 이름" })).toEqual({ ...now, title: "새 이름" });
    expect(edited(now, task, { ...task, status: "review", points: undefined })).toMatchObject({ status: "review", end: "2026-12-30T23:59" });
  });
  it("비운 칸도 고친 것이고, 시작과 끝은 함께 넣는다", () => {
    const opened: Item = { ...task, description: "글", points: 3 };
    const saved = edited({ ...opened, end: "2026-12-30T23:59" }, opened, { ...opened, description: undefined, start: "2026-12-21T00:00" });
    expect(saved).toMatchObject({ description: undefined, points: 3, start: "2026-12-21T00:00", end: "2026-12-22T23:59" });
  });
});

describe("지난 업무", () => {
  const done = (id: string, doneOn: string, title = id): Item => ({ ...task, id, title, status: "done", doneOn });
  it("끝낸 지 7일이 지난 업무만이다 (오늘까지 7일은 완료 칸에 남는다)", () => {
    expect(isPast(done("a", "2026-12-17"), "2026-12-23")).toBe(false);
    expect(isPast(done("a", "2026-12-16"), "2026-12-23")).toBe(true);
    expect(isPast({ ...done("a", "2026-01-01"), status: "doing" }, "2026-12-23")).toBe(false);
    expect(isPast({ ...event, status: "done", doneOn: "2026-01-01" }, "2026-12-23")).toBe(false);
  });
  it("최근에 끝낸 순이고, 제목은 띄어쓰기와 대소문자를 보지 않고 찾는다", () => {
    const all = [done("a", "2026-10-02", "월간 보고"), done("b", "2026-12-01", "PPT 자료 정리"), done("c", "2025-12-30", "월간보고 초안"), done("d", "2026-12-22", "월간 보고")];
    expect(pastTasks(all, "2026-12-23").map((i) => i.id)).toEqual(["b", "a", "c"]);
    expect(pastTasks(all, "2026-12-23", " 월간보 고").map((i) => i.id)).toEqual(["a", "c"]);
    expect(pastTasks(all, "2026-12-23", "ppt").map((i) => i.id)).toEqual(["b"]);
  });
});
