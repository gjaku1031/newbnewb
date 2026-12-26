import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { LogEntry, LogSend, PartState } from "@/lib/workLog";
import { seoulNow } from "@/lib/today";
import { BeeperError, findMyRoom, sendMessage, uploadFile } from "../beeper";
import type { Ctx } from "../context";
import { statement, type Db } from "../db/client";
import { dtIn } from "../db/convert";
import { workLogEntries, workLogProfile, workLogSends } from "../db/schema";
import { NOW } from "../db/time";

/** 업무일지: 하루의 기록과, 나와의 채팅으로 보내기. 나누는 것은 drafts.ts의 newb.worklog, 파일은 화면이 만든다 */

/** 아직 순서를 정하지 않은 것은 뒤에, 시간 순으로 */
const DAY = `select json_object(
  'entries', (select json_group_array(json_object('id', id, 'start', start, 'end', "end", 'text', text, 'state', state)) from (select * from work_log_entries where day = ?1 order by sort is null, sort, start, id)),
  'last', (select max(day) from work_log_entries where day < ?1),
  'sentAt', (select replace(substr(max(at), 1, 16), ' ', 'T') from work_log_sends where day = ?1 and 'sent' in (text_state, file_state)),
  'writer', coalesce((select writer from work_log_profile where id = 1), ''),
  'logo', (select logo from work_log_profile where id = 1)) as j`;

/** WorkLogDay 모양의 JSON 글자 (GET /api/worklogs/:day) */
export const loadDay = async (db: Db, day: string) => (await db.$client.prepare(DAY).bind(day).first<string>("j"))!;

export async function saveEntry(db: Db, day: string, { id, ...entry }: LogEntry) {
  await db.insert(workLogEntries).values({ id, day, ...entry }).onConflictDoUpdate({ target: workLogEntries.id, set: { day, ...entry } });
}

export async function deleteEntry(db: Db, id: string) {
  await db.delete(workLogEntries).where(eq(workLogEntries.id, id));
}

/** ids: 중요한 것부터 */
export async function orderEntries(db: Db, ids: string[]) {
  const list = JSON.stringify(ids);
  await statement(db, sql`update ${workLogEntries} set sort = (select key from json_each(${list}) where value = ${workLogEntries.id}) where id in (select value from json_each(${list}))`);
}

export async function saveWriter(db: Db, writer: string) {
  await db.insert(workLogProfile).values({ id: 1, writer }).onConflictDoUpdate({ target: workLogProfile.id, set: { writer } });
}

/* ───────── 나와의 채팅으로 보내기 ───────── */

type Part = "text" | "file";
const column = { text: "textState", file: "fileState" } as const;

/**
 * 과 업무일지는 글로, 업무일지는 파일로 보낸다. 받는 방은 나 혼자 있는 방뿐이고 화면이 고르지 않는다.
 * 보내기 전에 줄을 먼저 만들고, 확실히 나가지 않은 것(failed)만 집어서 보낸다.
 * 같은 번호로 다시 부르면 못 보낸 것만 다시 나가므로 두 번 나가지 않는다.
 */
export async function sendWorkLog(c: Ctx, { id, day, text, file }: { id: string; day: string; text: string; file: { name: string; content: string } }): Promise<LogSend> {
  const { db } = c;
  await db.insert(workLogSends).values({ id, day, at: dtIn(seoulNow())!, textState: "failed", fileState: "failed" }).onConflictDoNothing();
  const claim = (name: "text_state" | "file_state") => sql<PartState>`iif(${sql.raw(name)} = 'failed', 'sending', ${sql.raw(name)})`;
  const [claimed] = await db
    .update(workLogSends)
    .set({ textState: claim("text_state"), fileState: claim("file_state"), error: null, updatedAt: NOW })
    // 보내는 중인 것이 있으면 다른 요청이 하고 있는 일이다
    .where(and(eq(workLogSends.id, id), ne(workLogSends.textState, "sending"), ne(workLogSends.fileState, "sending"), sql`'failed' in (text_state, file_state)`))
    .returning();
  if (claimed) {
    const mine = (["text", "file"] as const).filter((p) => claimed[column[p]] === "sending");
    // 화면을 닫아도 끝까지 보내고 결과를 적는다
    const sending = deliver(c, id, mine, text, file);
    c.waitUntil(sending);
    await sending;
  }
  return loadSend(db, id);
}

async function deliver({ db, env }: Ctx, id: string, parts: Part[], text: string, file: { name: string; content: string }) {
  const mark = (part: Part, state: PartState, error?: string) =>
    db.update(workLogSends).set({ [column[part]]: state, ...(error ? { error } : {}), updatedAt: NOW }).where(and(eq(workLogSends.id, id), inArray(workLogSends[column[part]], ["sending"])));
  const why = (e: unknown) => (e instanceof BeeperError ? e.message : "보내지 못했어요.");
  let room: string;
  try {
    room = await findMyRoom(env);
  } catch (e) {
    for (const part of parts) await mark(part, "failed", why(e));
    return;
  }
  for (const part of parts) {
    try {
      const state = part === "text" ? await sendMessage(env, room, { text }) : await sendMessage(env, room, { attachment: await uploadFile(env, file.name, file.content) });
      await mark(part, state);
    } catch (e) {
      await mark(part, "failed", why(e));
    }
  }
}

async function loadSend(db: Db, id: string): Promise<LogSend> {
  // 보내다 Worker가 끊기면 '보내는 중'으로 남는다. 3분이 지나면 결과를 모르는 것이다
  const [row] = await db
    .select({ id: workLogSends.id, text: workLogSends.textState, file: workLogSends.fileState, error: workLogSends.error, stale: sql<number>`${workLogSends.updatedAt} < strftime('%Y-%m-%d %H:%M:%f', 'now', '-180 seconds')` })
    .from(workLogSends)
    .where(eq(workLogSends.id, id));
  const shown = (s: PartState): PartState => (s === "sending" && row.stale ? "unknown" : s);
  return { id, text: shown(row.text), file: shown(row.file), error: row.error ?? undefined };
}
