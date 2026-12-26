import { and, eq, sql } from "drizzle-orm";
import { hideSecrets, type FoundAlert, type KakaoInput, type ReadRoom } from "@/lib/kakaoRead";
import { seoulNow, seoulToday } from "@/lib/today";
import { newId } from "@/worker/ids";
import { BeeperError, newMessages } from "../beeper";
import type { Ctx } from "../context";
import { dtIn } from "../db/convert";
import { statement, type Db } from "../db/client";
import { alerts, kakaoState, notes, rooms, scheduledRuns } from "../db/schema";
import { enqueue } from "../jobs/queue";
import { BadResult, type WorkerKind } from "../jobs/types";

/**
 * '매일 읽기'를 켠 방의 새 글을 가져와 Claude 작업(newb.kakao)으로 넘긴다.
 * 읽기만 한다 — 이 과정에서 카톡으로 아무것도 보내지 않는다.
 * 받은 글은 작업이 끝나면 지워지고(jobs.input), 알림에 쓰인 줄만 남는다.
 */
const KIND = "newb.kakao";
const REF = "daily";
/** 방 하나에서 Claude에게 넘기는 글자 수. 넘치면 오래된 것을 버린다 */
const MAX_CHARS = 40_000;

type Outcome = { ok: true; count: number } | { ok: false; error: string };

const setState = (db: Db, set: { readAt?: string; readCount?: number; readError: string | null }) =>
  db.insert(kakaoState).values({ id: 1, ...set }).onConflictDoUpdate({ target: kakaoState.id, set });

export async function readRooms(c: Pick<Ctx, "db" | "env">, priority: 0 | 1 = 0): Promise<Outcome> {
  const { db, env } = c;
  const targets = await db.select().from(rooms).where(and(eq(rooms.registered, true), eq(rooms.readDaily, true), eq(rooms.missing, false)));
  if (!targets.length) return { ok: false, error: "설정에서 매일 읽을 방을 골라 주세요." };
  const now = seoulNow();
  // 처음 읽는 방은 하루 전부터
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const read: ReadRoom[] = [];
  let count = 0;
  try {
    for (const room of targets) {
      const found = await newMessages(env, room.id, room.readTo, since);
      if (!found.length) continue;
      const texts = found.filter((m) => m.text?.trim() && !m.isDeleted);
      count += texts.length;
      let left = MAX_CHARS;
      const kept = [];
      for (const m of texts.reverse()) {
        const text = hideSecrets(m.text!.trim().slice(0, 4000));
        if ((left -= text.length) < 0) break;
        kept.push({ id: m.id, at: seoulNow(new Date(m.timestamp)), name: m.senderName?.trim() ?? "", mine: !!m.isSender, text });
      }
      read.push({ id: room.id, name: room.name, readTo: found.at(-1)!.sortKey, messages: kept.reverse() });
    }
  } catch (e) {
    if (!(e instanceof BeeperError)) throw e;
    await setState(db, { readError: e.message });
    return { ok: false, error: e.message };
  }
  const state = setState(db, { readAt: dtIn(now)!, readCount: count, readError: null });
  if (count) await db.batch([state, enqueue(db, { kind: KIND, ref: REF, input: { today: now.slice(0, 10), rooms: read }, priority })]);
  else await state;
  return { ok: true, count };
}

/* ───────── 매일 정한 시각에 (wrangler.jsonc의 crons가 5분마다 부른다) ───────── */

const RUN = "kakao";
const DUE = `select coalesce((select morning_time from user_settings where id = 1), '08:00') <= ?2
  and not exists(select 1 from scheduled_runs where job = '${RUN}' and run_date = ?1)
  and exists(select 1 from rooms where registered and read_daily and not missing) as due`;

/** 하루에 한 번. PC가 꺼져 있으면 켜질 때까지 다음 차례에 다시 해 본다 */
export async function readDaily(c: Pick<Ctx, "db" | "env">, now = seoulNow()) {
  const { db } = c;
  const today = now.slice(0, 10);
  if (!(await db.$client.prepare(DUE).bind(today, now.slice(11, 16)).first<number>("due"))) return;
  // 먼저 넣은 쪽만 읽는다
  const mine = await db.insert(scheduledRuns).values({ job: RUN, runDate: today }).onConflictDoNothing().returning({ job: scheduledRuns.job });
  if (!mine.length) return;
  const giveBack = () => db.delete(scheduledRuns).where(and(eq(scheduledRuns.job, RUN), eq(scheduledRuns.runDate, today)));
  try {
    const r = await readRooms(c, 1);
    if (!r.ok) return void (await giveBack());
  } catch (error) {
    await giveBack();
    throw error;
  }
  await db.delete(scheduledRuns).where(sql`${scheduledRuns.runDate} < date(${today}, '-30 days')`);
}

/** 지금의 일정·업무·노트·위키 목록까지 SQLite가 붙인다 (Worker CPU를 쓰지 않게) */
const LOAD = `select json_set(?1,
  '$.events', (select json_group_array(json_object('id', id, 'title', title, 'start', replace(substr(start_at, 1, 16), ' ', 'T'), 'end', replace(substr(end_at, 1, 16), ' ', 'T'))) from items where kind = 'event' and start_at >= ?2),
  '$.tasks', (select json_group_array(title) from items where kind = 'task' and status <> 'done'),
  '$.notes', (select json_group_array(text) from notes),
  '$.pages', (select json_group_array(json_object('slug', slug, 'title', title, 'summary', summary)) from wiki_pages)) as j`;

export const kakaoJob: WorkerKind = {
  // 읽는 동안 또 누르면 같은 글을 두 번 넘기게 된다
  once: true,
  load: (db, job) => db.$client.prepare(LOAD).bind(job.input, seoulToday()).first<string>("j"),
  apply(db, job, result) {
    const found = result as FoundAlert[];
    if (!Array.isArray(found) || found.length > 200 || !found.every((f) => typeof f?.source === "string" && typeof f.quote === "string" && f.proposal)) throw new BadResult("카톡 정리 결과의 모양이 달라요");
    const list = JSON.stringify(
      found.map((f) => {
        const id = newId("a");
        return { ...f, id, proposal: f.proposal.kind === "note" ? { ...f.proposal, noteId: `n${id}` } : f.proposal, saidAt: dtIn(f.saidAt) };
      }),
    );
    const { rooms: read } = JSON.parse(job.input) as KakaoInput;
    return [
      // 전에 만든 글이면 넣지 않는다
      statement(db, sql`insert into ${alerts} (id, source, proposal, quote, by_role, room, said_at)
        select value ->> 'id', value ->> 'source', value -> 'proposal', value ->> 'quote', value ->> 'by', value ->> 'room', value ->> 'saidAt' from json_each(${list}) where true
        on conflict (source) do nothing`),
      // 명심할 말은 바로 노트에 (방금 넣은 것만)
      statement(db, sql`insert into ${notes} (id, text, created_on, claude, by_role, quote, sort)
        select a.proposal ->> 'noteId', a.proposal ->> 'title', substr(a.said_at, 1, 10), 1, a.by_role, a.quote, (select coalesce(min(sort), 0) from ${notes}) - 1 - j.key
        from json_each(${list}) j join ${alerts} a on a.id = j.value ->> 'id' where a.proposal ->> 'kind' = 'note'`),
      statement(db, sql`update ${rooms} set read_to = (select value ->> 'readTo' from json_each(${JSON.stringify(read.map(({ id, readTo }) => ({ id, readTo })))}) where value ->> 'id' = ${rooms.id})
        where read_daily and id in (select value ->> 'id' from json_each(${JSON.stringify(read.map(({ id }) => ({ id })))}))`),
    ];
  },
  fail: (db) => [setState(db, { readError: "Claude가 읽은 글을 정리하지 못했어요. 다시 읽어 주세요." })],
};
