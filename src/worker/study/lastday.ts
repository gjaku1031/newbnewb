import type { D1Database } from "@cloudflare/workers-types";
import { CUTOFF, MINE_MAX, type LastDay, type Missed } from "@/modules/study/lastday";

/** 시험 전날 '이것만 봐'. 글은 study_sheets에 따로 넣고, 끝까지 틀린 문제는 풀이 기록에서 고른다 */

const asDbTime = (now: Date) => now.toISOString().slice(0, 19).replace("T", " ");

export async function loadLastDay(db: D1Database, who: string, now = new Date()): Promise<LastDay> {
  // 전날에 푼 것 때문에 목록이 바뀌지 않게 정해진 때까지의 기록만 본다
  const until = [asDbTime(now), CUTOFF].sort()[0];
  const [sheet, missed, learned] = await db.batch([
    db.prepare("select body from study_sheets where id = 'lastday'"),
    db
      .prepare(
        `with tried as (
           select question_id, ok = 0 or unsure = 1 miss,
             row_number() over (partition by question_id order by created_at desc, rowid desc) recent,
             sum(ok = 0 or unsure = 1) over (partition by question_id) misses
           from study_attempts where who = ? and created_at <= ?)
         select q.id, q.subject, q.stem, q.box, json_extract(q.choices, '$[' || q.answer || ']') answer, json_extract(q.detail, '$.tip') tip
         from tried join study_questions q on q.id = question_id
         where recent = 1 and miss order by misses desc, q.freq desc, q.id limit ${MINE_MAX}`,
      )
      .bind(who, until),
    db.prepare("select line from study_learned where who = ?").bind(who),
  ]);
  const body = (sheet.results as { body: string }[])[0]?.body;
  return { at: now.toISOString(), sheet: body ? JSON.parse(body) : null, missed: missed.results as unknown as Missed[], learned: (learned.results as { line: string }[]).map((r) => r.line) };
}

/** 저장한 때를 돌려준다. 화면이 받아 둔 목록보다 나중 것인지 안다 */
export const setLearned = (db: D1Database, who: string, line: string, on: boolean, now = () => new Date()) =>
  db
    .prepare(on ? "insert or ignore into study_learned (who, line) values (?, ?)" : "delete from study_learned where who = ? and line = ?")
    .bind(who, line)
    .run()
    .then(() => ({ at: now().toISOString() }));
