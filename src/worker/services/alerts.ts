import { and, eq, sql } from "drizzle-orm";
import { saidLine, type Alert, type Proposal } from "@/lib/kakaoTypes";
import { seoulToday } from "@/lib/today";
import type { Item } from "@/lib/types";
import { newId } from "@/worker/ids";
import { statement, type Db } from "../db/client";
import { guard, isGuardFailure } from "../db/guard";
import { alerts, items } from "../db/schema";
import { HttpError } from "../http";
import type { Statement } from "../jobs/types";
import { writeItem } from "./items";
import { keepInWiki } from "./wikiWrite";

/** 카톡에서 읽은 것의 수락과 거절. 수락하기 전에는 아무것도 들어가지 않는다 */

type Said = Pick<Alert, "by" | "saidAt" | "quote">;

const newItem = (p: Extract<Proposal, { kind: "task" | "event" }>, said: Said): Item => {
  const base = { id: newId("i"), title: p.title, tags: [], subItems: [], wikiRefs: [], createdAt: seoulToday(), description: saidLine(said), from: said.by };
  if (p.kind === "task") return { ...base, kind: "task", start: p.start && `${p.start}T00:00`, end: p.end && `${p.end}T23:59`, allDay: true, priority: p.priority, status: "todo" };
  return { ...base, kind: "event", start: `${p.date}T${p.time ?? "00:00"}`, end: p.time ? (p.endTime ? `${p.date}T${p.endTime}` : null) : `${p.date}T23:59`, allDay: p.time ? undefined : true, location: p.place };
};

/** 한 번만 들어간다. edited: '고쳐서 넣기'로 사람이 고친 항목 */
export async function acceptAlert(db: Db, id: string, edited?: Item): Promise<{ itemId?: string; slug?: string }> {
  const [a] = await db.select().from(alerts).where(and(eq(alerts.id, id), eq(alerts.state, "new")));
  if (!a) throw new HttpError(409, "이미 고른 알림이에요");
  const p = a.proposal;
  const said: Said = { by: a.byRole, saidAt: a.saidAt.slice(0, 16).replace(" ", "T"), quote: a.quote };
  let writes: Statement[];
  let ref: { itemId?: string; slug?: string };

  if (p.kind === "task" || p.kind === "event") {
    const item = edited ?? newItem(p, said);
    writes = [...writeItem(db, item)];
    ref = { itemId: item.id };
  } else if (p.kind === "move") {
    const at = (t: string) => `${p.date} ${t}:00`;
    writes = [
      guard(db, sql`exists(select 1 from ${items} where id = ${p.itemId} and kind = 'event')`),
      // 끝 시각을 모르면 일정의 길이를 지킨다
      statement(db, sql`update ${items} set
        end_at = ${p.endTime ? at(p.endTime) : sql`iif(end_at is null or all_day, null, datetime(${at(p.time)}, (julianday(end_at) - julianday(start_at)) || ' days'))`},
        start_at = ${at(p.time)}, all_day = 0, description = coalesce(description || char(10, 10), '') || ${saidLine(said)}
        where id = ${p.itemId}`),
    ];
    ref = { itemId: p.itemId };
  } else if (p.kind === "wiki") {
    const kept = await keepInWiki(db, { slug: p.slug, title: p.title }, [p.title]);
    writes = [kept.write];
    ref = { slug: kept.slug };
  } else throw new HttpError(400, "고를 수 없는 알림이에요");

  try {
    await db.batch([guard(db, sql`exists(select 1 from ${alerts} where id = ${id} and state = 'new')`), ...writes, db.update(alerts).set({ state: "accepted", ...ref }).where(eq(alerts.id, id))]);
  } catch (e) {
    if (isGuardFailure(e)) throw new HttpError(409, p.kind === "move" ? "일정이 지워졌거나 이미 고른 알림이에요" : "이미 고른 알림이에요");
    throw e;
  }
  return ref;
}

export async function rejectAlert(db: Db, id: string) {
  await db.update(alerts).set({ state: "rejected" }).where(and(eq(alerts.id, id), eq(alerts.state, "new")));
}
/** 거절한 것을 다시 본다 */
export async function reopenAlert(db: Db, id: string) {
  await db.update(alerts).set({ state: "new" }).where(and(eq(alerts.id, id), eq(alerts.state, "rejected")));
}
/** 노트에 바로 올린 것들을 봤다 */
export async function seeAlerts(db: Db) {
  await db.update(alerts).set({ seen: true }).where(eq(alerts.seen, false));
}
