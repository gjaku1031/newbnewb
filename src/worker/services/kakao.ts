import { and, eq, sql } from "drizzle-orm";
import type { Report, SendState } from "@/lib/kakaoTypes";
import { seoulNow } from "@/lib/today";
import { BeeperError, checkBeeper, listRooms, sendMessage } from "../beeper";
import type { Ctx } from "../context";
import { dtIn } from "../db/convert";
import { statement, type Db } from "../db/client";
import { guard, isGuardFailure } from "../db/guard";
import { kakaoState, reports, reportSends, rooms } from "../db/schema";
import { NOW } from "../db/time";

/** 채팅방 등록과 보고 보내기. 읽어 온 글은 kakaoRead.ts */

type Failure = { ok: false; error: string };

/* ───────── 채팅방 ───────── */

/** Beeper의 방 목록을 다시 가져온다. 방은 번호로 알아보고, 이름이 바뀌었으면 따라 바꾼다. 사라진 방은 지우지 않고 표시만 */
export async function syncRooms(c: Ctx): Promise<{ ok: true; added: number } | Failure> {
  let found: Awaited<ReturnType<typeof listRooms>>;
  try {
    found = await listRooms(c.env);
  } catch (e) {
    if (e instanceof BeeperError) return { ok: false, error: e.message };
    throw e;
  }
  const { db } = c;
  const list = JSON.stringify(found);
  // 처음 가져올 때는 모두 새 방이라 표시하지 않는다
  const [[{ had }]] = await db.batch([
    db.select({ had: sql<number>`count(*)` }).from(rooms),
    db.update(rooms).set({ fresh: false }),
    statement(db, sql`insert into ${rooms} (id, name, detail, fresh) select value ->> 'id', value ->> 'name', value ->> 'detail', exists(select 1 from ${rooms}) from json_each(${list}) where true
      on conflict (id) do update set name = excluded.name, detail = excluded.detail, missing = 0`),
    db.update(rooms).set({ missing: true, fresh: false }).where(sql`${rooms.id} not in (select value ->> 'id' from json_each(${list}))`),
    // 등록하지 않은 방은 사라지면 남겨 둘 까닭이 없다
    db.delete(rooms).where(and(eq(rooms.missing, true), eq(rooms.registered, false))),
    db.insert(kakaoState).values({ id: 1, syncedAt: dtIn(seoulNow()) }).onConflictDoUpdate({ target: kakaoState.id, set: { syncedAt: dtIn(seoulNow()) } }),
  ]);
  const [{ added }] = await db.select({ added: sql<number>`count(*)` }).from(rooms).where(eq(rooms.fresh, true));
  return { ok: true, added: had ? added : 0 };
}

/** 등록하고 빼기, 매일 읽기. 뺀 방은 읽지도 않는다 */
export async function setRoom(db: Db, id: string, set: { registered: boolean; readDaily: boolean }) {
  // 다시 켜면 그때부터의 글만 읽는다
  await db.update(rooms).set({ registered: set.registered, readDaily: set.registered && set.readDaily, readTo: sql`iif(${set.readDaily ? 1 : 0}, ${rooms.readTo}, null)` }).where(eq(rooms.id, id));
}

/* ───────── 보고 보내기 ───────── */
/* 보내다 Worker가 끊기면 '보내는 중'으로 남는다. 3분이 지나면 화면에는 '결과 모름'으로 보인다 (workspace.ts) */

/**
 * 등록한 방에 글자 그대로 보낸다. 방마다 줄을 먼저 만들고 보내므로,
 * 같은 보고(id)를 다시 불러도(두 번 누르거나 응답을 못 받고 다시 보낸 경우) 또 나가지 않는다.
 */
export async function sendReport(c: Ctx, { id, text, roomIds }: { id: string; text: string; roomIds: string[] }): Promise<Report> {
  const { db } = c;
  const list = JSON.stringify([...new Set(roomIds)]);
  try {
    await db.batch([
      guard(db, sql`not exists(select 1 from ${reports} where id = ${id})`),
      db.insert(reports).values({ id, text, at: dtIn(seoulNow())! }),
      statement(db, sql`insert into ${reportSends} (report_id, room_id, room_name, state, sort)
        select ${id}, r.id, r.name, 'sending', j.key from json_each(${list}) j join ${rooms} r on r.id = j.value where r.registered and not r.missing`),
      // 고른 방 가운데 하나라도 보낼 수 없으면 아무 데도 보내지 않는다 (확인한 화면과 다르게 나가지 않게)
      guard(db, sql`(select count(*) from ${reportSends} where report_id = ${id}) = json_array_length(${list})`),
    ]);
  } catch (error) {
    if (!isGuardFailure(error)) throw error;
    const made = await loadReport(db, id);
    if (made) return made;
    throw new BeeperError("보낼 수 없는 방이 있어요. 설정에서 채팅방을 확인해 주세요.");
  }
  return deliver(c, id);
}

/** 확실히 나가지 않은 방에만 다시 보낸다. 결과를 모르는 방은 사람이 카톡에서 보고 정한다 */
export async function retryReport(c: Ctx, id: string): Promise<Report | null> {
  const { db } = c;
  const claimed = await db.update(reportSends).set({ state: "sending", error: null }).where(and(eq(reportSends.reportId, id), eq(reportSends.state, "failed"))).returning({ roomId: reportSends.roomId });
  return claimed.length ? deliver(c, id, claimed.map((r) => r.roomId)) : loadReport(db, id);
}

async function deliver(c: Ctx, id: string, only?: string[]): Promise<Report> {
  const { db } = c;
  const report = (await loadReport(db, id))!;
  const targets = report.rooms.filter((r) => r.state === "sending" && (!only || only.includes(r.id)));
  const mark = (state: SendState, error: string | null, roomId?: string) =>
    db
      .update(reportSends)
      .set({ state, error, updatedAt: NOW })
      .where(and(eq(reportSends.reportId, id), eq(reportSends.state, "sending"), roomId ? eq(reportSends.roomId, roomId) : sql`${reportSends.roomId} in (select value from json_each(${JSON.stringify(targets.map((r) => r.id))}))`));
  const work = async () => {
    try {
      // 꺼져 있으면 보내 보기 전에 안다 → '모름'이 아니라 '못 보냄'
      await checkBeeper(c.env);
    } catch (e) {
      return void (await mark("failed", e instanceof BeeperError ? e.message : "보내지 못했어요."));
    }
    for (const room of targets) {
      try {
        const state = await sendMessage(c.env, room.id, { text: report.text });
        await mark(state, null, room.id);
      } catch (e) {
        await mark("failed", e instanceof BeeperError ? e.message : "보내지 못했어요.", room.id);
      }
    }
  };
  // 화면을 닫아도 남은 방까지 보내고 결과를 적는다
  const sending = work();
  c.waitUntil(sending);
  await sending;
  return (await loadReport(db, id))!;
}

async function loadReport(db: Db, id: string): Promise<Report | null> {
  const [[report], sends] = await db.batch([db.select().from(reports).where(eq(reports.id, id)), db.select().from(reportSends).where(eq(reportSends.reportId, id)).orderBy(reportSends.sort)]);
  if (!report) return null;
  return {
    id,
    text: report.text,
    at: report.at.slice(0, 16).replace(" ", "T"),
    rooms: sends.map((s) => ({ id: s.roomId, name: s.roomName, state: s.state, error: s.error ?? undefined })),
  };
}
