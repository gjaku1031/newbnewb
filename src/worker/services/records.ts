import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import { and, eq, sql } from "drizzle-orm";
import { seoulNow } from "@/lib/today";
import { dtIn } from "@/server/db/convert";
import { statement, type Db } from "../db/client";
import { guard, retryOnGuard } from "../db/guard";
import { items, questions, rescheduleProposals } from "../db/schema";
import { NOW } from "../db/time";

/* ───────── 질문 기록 ───────── */

export async function setQuestionFeedback(db: Db, id: string, feedback: "up" | "down" | null) {
  await db.update(questions).set({ feedback }).where(eq(questions.id, id));
}

/**
 * 알아온 답 기록 → 그 항목은 완료. 알아올 것이 모두 끝나면 질문도 해결됨.
 * 읽어서 고쳐 쓰지 않고 그 칸만 바꾸는 한 문장이라, 다른 기기에서 동시에 적은 답을 서로 덮어쓰지 않는다.
 */
export async function answerMissing(db: Db, id: string, index: number, answer: string) {
  const at = `$[${index}]`;
  await db
    .update(questions)
    .set({
      missing: sql`json_set(${questions.missing}, ${`${at}.done`}, json('true'), ${`${at}.answer`}, ${answer})`,
      status: sql`case when exists(select 1 from json_each(${questions.missing}) m where m.key <> ${index} and not coalesce(m.value ->> 'done', 0))
        then ${questions.status} else 'resolved' end`,
    })
    .where(and(eq(questions.id, id), sql`json_type(${questions.missing}, ${at}) = 'object'`));
}

/* ───────── 재배치 제안 ───────── */

type Times = { start: string | null; end: string | null };

/** 날짜를 옮기면 시작·끝을 같은 만큼 민다. 날짜가 없던 할 일은 그날 하루로 놓는다 (시각은 DB 글자 그대로) */
function moveTo(item: Times, from: string | undefined, to: string): Times & { allDay: boolean } {
  if (!item.start) return { start: `${to} 00:00:00`, end: `${to} 23:59:00`, allDay: true };
  const diff = differenceInCalendarDays(parseISO(to), parseISO(from ?? item.start.slice(0, 10)));
  const shift = (v: string | null) => v && `${format(addDays(parseISO(v.slice(0, 10)), diff), "yyyy-MM-dd")}${v.slice(10)}`;
  return { start: shift(item.start), end: shift(item.end), allDay: false };
}

/**
 * 수락한 변경만 항목에 반영 (한 번만). 옮긴 항목 수를 돌려준다.
 * 두 탭에서 동시에 눌러도, 그 사이 항목 날짜를 고쳐도 어긋나지 않게 — 아직 반영 전이고 항목이 읽은 그대로일 때만 쓴다.
 */
export async function applyReschedule(db: Db, id: string, acceptedItemIds: string[]): Promise<number> {
  const accepted = new Set(acceptedItemIds);
  return retryOnGuard(async () => {
    const [[p], rows] = await db.batch([
      db.select({ items: rescheduleProposals.items, appliedAt: rescheduleProposals.appliedAt }).from(rescheduleProposals).where(eq(rescheduleProposals.id, id)),
      db
        .select({ id: items.id, start: items.startAt, end: items.endAt })
        .from(items)
        .where(sql`${items.id} in (select value from json_each(${JSON.stringify(acceptedItemIds)}))`),
    ]);
    if (!p || p.appliedAt) return 0;
    const byId = new Map(rows.map((r) => [r.id, r]));
    const moves = p.items.flatMap((c) => {
      const item = byId.get(c.itemId);
      return item ? [{ id: item.id, was: { start: item.start, end: item.end }, to: moveTo(item, c.fromDate, c.toDate), priority: c.toPriority }] : [];
    });
    const list = JSON.stringify(moves);
    await db.batch([
      guard(
        db,
        sql`exists(select 1 from ${rescheduleProposals} where id = ${id} and applied_at is null)
          and not exists(select 1 from json_each(${list}) j left join ${items} i on i.id = j.value ->> '$.id'
            where i.id is null or i.start_at is not j.value ->> '$.was.start' or i.end_at is not j.value ->> '$.was.end')`,
      ),
      // 날짜·우선순위만 바꾼다 — 그 사이 고친 제목·하위 항목은 건드리지 않는다
      statement(
        db,
        sql`update ${items} set start_at = j.value ->> '$.to.start', end_at = j.value ->> '$.to.end',
          all_day = all_day or j.value ->> '$.to.allDay', priority = j.value ->> '$.priority', updated_at = ${NOW}
          from json_each(${list}) j where ${items.id} = j.value ->> '$.id'`,
      ),
      db
        .update(rescheduleProposals)
        .set({ appliedAt: dtIn(seoulNow()), items: p.items.map((c) => ({ ...c, accepted: accepted.has(c.itemId) })) })
        .where(eq(rescheduleProposals.id, id)),
    ]);
    return moves.length;
  });
}
