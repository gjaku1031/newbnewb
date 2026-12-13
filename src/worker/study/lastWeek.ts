import type { D1Database } from "@cloudflare/workers-types";
import { DONT_KNOW, type Mock, type MockPart, type Picks } from "@/modules/study/types";
import { HttpError } from "../http";
import { koreaDate, nextReview, shuffle } from "./review";
import { nextStreak } from "./streak";

/** 마지막 주: 모의고사와 어려운 문제 마라톤. 규칙은 docs/STUDY_PLAN.md '마지막 주' */

/* ───────── 모의고사 ───────── */

/** 과목마다 실제 시험과 같은 문제 수 */
const A_SUBJECT = 25;

/**
 * 한 교시의 문제. 과목마다 시험 번호 자리(1~25번)별로 하나씩, 최신 회차부터.
 * 이미 낸 모의고사의 문제는 빼므로 벌끼리 겹치지 않는다. 남은 문제가 없는 자리는 그 과목의 다른 최신 문제로 채운다.
 */
const PICK_MOCK = `with fresh as (
    select q.*, substr(q.id, 7) slot, row_number() over (partition by q.subject, substr(q.id, 7) order by q.id desc) nth
    from study_questions q join study_subjects s on s.id = q.subject
    where s.period = ?2 and q.id not in (select j.value from study_mocks m, json_each(m.ids) j where m.who = ?1)),
  ranked as (select *, row_number() over (partition by subject order by nth, id desc) n from fresh)
  select r.id, json_array_length(r.choices) size, r.answer, st.answer_at last
  from ranked r left join study_states st on st.who = ?1 and st.question_id = r.id
  where n <= ${A_SUBJECT} order by r.subject, r.slot, r.id`;

/** 누른 때부터 시계가 간다. 이미 시작했으면 그대로 둔다 (두 기기에서 함께 눌러도 한 벌) */
export async function startMock(db: D1Database, who: string, { no, period }: { no: number; period: number }, now = new Date()) {
  const { results } = await db.prepare(PICK_MOCK).bind(who, period).all<{ id: string; size: number; answer: number; last: number | null }>();
  if (!results.length) throw new HttpError(404, "낼 문제가 없어요");
  const orders = results.map((q) => shuffle(q.size, q.answer, q.last ?? q.answer).join(""));
  await db
    .prepare("insert or ignore into study_mocks (who, no, period, ids, orders, started_at) values (?, ?, ?, ?, ?, ?)")
    .bind(who, no, period, JSON.stringify(results.map((q) => q.id)), JSON.stringify(orders), now.toISOString())
    .run();
  return loadMock(db, who, no, now);
}

/** 고른 답을 더한다. 번호만 보내므로 다른 기기에서 고른 것을 덮지 않는다. null이면 고른 것을 지운다 */
const PUT_PICKS = "update study_mocks set picks = json_patch(picks, ?4) where who = ?1 and no = ?2 and period = ?3 and finished_at is null";

export async function savePicks(db: D1Database, who: string, { no, period, picks }: { no: number; period: number; picks: Picks }) {
  const { meta } = await db.prepare(PUT_PICKS).bind(who, no, period, JSON.stringify(picks)).run();
  if (!meta.changes) throw new HttpError(409, "이미 채점한 교시예요");
}

type MockRow = Omit<MockPart, "ids" | "orders" | "picks" | "marks"> & { ids: string; orders: string; picks: string; marks: string | null };

export async function loadMock(db: D1Database, who: string, no: number, now = new Date()): Promise<Mock> {
  const { results } = await db
    .prepare(
      `select period, ids, orders, picks, started_at startedAt, finished_at finishedAt,
         case when finished_at is not null then (
           select json_group_array(json_object('subject', q.subject, 'chapter', q.chapter, 'answer', q.answer))
           from (select q.* from json_each(m.ids) j join study_questions q on q.id = j.value order by j.key) q) end marks
       from study_mocks m where who = ? and no = ? order by period`,
    )
    .bind(who, no)
    .all<MockRow>();
  return {
    now: now.toISOString(),
    parts: results.map((r) => ({
      ...r,
      ids: JSON.parse(r.ids),
      orders: (JSON.parse(r.orders) as string[]).map((o) => [...o].map(Number)),
      picks: JSON.parse(r.picks),
      marks: r.marks && JSON.parse(r.marks),
    })),
  };
}

interface GradeRow {
  id: string;
  answer: number;
  pos: number;
  order: string;
  picked: number | null;
  stage: number | null;
  due: string | null;
  streak: number | null;
  answeredAt: string | null;
  round: number | null;
  roundOn: string | null;
  planRound: number | null;
}

/** 한 교시를 채점하고 푼 기록으로 남긴다. 고르지 않은 문제는 '모르겠어요'와 같다. 다시 보내도 한 번만 남는다 */
export async function finishMock(db: D1Database, who: string, { no, period, picks }: { no: number; period: number; picks: Picks }, now = new Date()) {
  const key = [who, no, period] as const;
  const [, read] = await db.batch([
    db.prepare(PUT_PICKS).bind(...key, JSON.stringify(picks)),
    db
      .prepare(
        `select q.id, q.answer, j.key pos, m.orders ->> ('$[' || j.key || ']') "order", m.picks ->> ('$."' || j.key || '"') picked,
           st.stage, st.due, st.streak, st.answered_at answeredAt, st.round, st.round_on roundOn, p.round planRound
         from study_mocks m, json_each(m.ids) j join study_questions q on q.id = j.value
         left join study_states st on st.who = m.who and st.question_id = q.id
         left join study_plans p on p.who = m.who
         where m.who = ? and m.no = ? and m.period = ? and m.finished_at is null order by j.key`,
      )
      .bind(...key),
  ]);
  const rows = read.results as unknown as GradeRow[];
  if (rows.length) {
    const graded = rows.map((r) => {
      const picked = r.picked ?? DONT_KNOW;
      const ok = picked === r.answer;
      const review = nextReview(r, ok, false, now);
      const counts = r.planRound !== null && (r.round ?? 0) < r.planRound;
      return {
        id: `${who}-mock-${no}-${period}-${r.pos}`,
        q: r.id,
        picked,
        ok: ok ? 1 : 0,
        stageBefore: r.stage,
        dueBefore: r.due,
        stage: review.stage,
        due: review.due,
        answerAt: String(r.order).indexOf(String(r.answer)),
        round: counts ? r.planRound : r.round,
        roundOn: counts ? koreaDate(now) : r.roundOn,
        streak: nextStreak(r, ok, now),
      };
    });
    const open = "exists (select 1 from study_mocks where who = ?1 and no = ?2 and period = ?3 and finished_at is null)";
    const of = (...names: string[]) => names.map((n) => `v.value ->> '${n}'`).join(", ");
    const values = JSON.stringify(graded);
    await db.batch([
      db
        .prepare(
          `insert or ignore into study_attempts (id, who, question_id, picked, ok, unsure, ms, stage_before, due_before, streak)
           select ${of("id")}, ?1, ${of("q", "picked", "ok")}, 0, 0, ${of("stageBefore", "dueBefore", "streak")} from json_each(?4) v where ${open}`,
        )
        .bind(...key, values),
      db
        .prepare(
          `insert into study_states (who, question_id, tries, last_ok, stage, due, answer_at, round, round_on, streak, answered_at)
           select ?1, ${of("q")}, 1, ${of("ok", "stage", "due", "answerAt", "round", "roundOn", "streak")}, ?5 from json_each(?4) v where ${open}
           on conflict (who, question_id) do update set tries = tries + 1, last_ok = excluded.last_ok, stage = excluded.stage, due = excluded.due, answer_at = excluded.answer_at,
             round = excluded.round, round_on = excluded.round_on, streak = excluded.streak, answered_at = excluded.answered_at`,
        )
        .bind(...key, values, now.toISOString()),
      db
        .prepare(`update study_mocks set finished_at = ?4, correct = ?5 where who = ?1 and no = ?2 and period = ?3 and finished_at is null`)
        .bind(...key, now.toISOString(), graded.filter((g) => g.ok).length),
    ]);
  }
  return loadMock(db, who, no, now);
}

/* ───────── 어려운 문제 마라톤 ───────── */

/** 한 판의 칸 수와 한 번에 내는 문제 수 */
const BOARD = 100;
const LAP = 10;
/** 지금 판의 번호 (?1 사람) */
const NOW_BOARD = "(select max(board) from study_states where who = ?1)";

/**
 * 하던 판을 다 칠했으면 다음 판을 만든다. 아직 못 끝낸 문제를 자주 나온 유형부터 담고, 자리가 남으면 이미 완료한 것도 담는다.
 * 판의 문제는 끝날 때까지 바뀌지 않는다. 새로 틀린 문제는 다음 판에 들어간다.
 */
const nextBoard = (db: D1Database, who: string) =>
  db
    .prepare(
      `update study_states set board = coalesce(${NOW_BOARD}, 0) + 1 where who = ?1
       and not exists (select 1 from study_states where who = ?1 and board = ${NOW_BOARD} and streak < 2)
       and exists (select 1 from study_states where who = ?1 and streak < 2)
       and question_id in (select s.question_id from study_states s join study_questions q on q.id = s.question_id
         where s.who = ?1 and s.streak is not null and (s.streak < 2 or s.board is null) order by s.streak < 2 desc, q.freq desc, s.question_id limit ${BOARD})`,
    )
    .bind(who)
    .run();

/**
 * 다음 열 문제: 지금 판에서 못 끝낸 것을 오래전에 푼 것부터. 열 개가 안 되면 사이를 두려고 판의 완료한 칸, 그다음 다른 푼 문제로 채운다.
 * 틀린 문제는 방금 푼 것이 되어 저절로 줄의 맨 뒤로 간다.
 */
export async function marathonQuery(db: D1Database, who: string) {
  await nextBoard(db, who);
  return db
    .prepare(
      `select id, size, answer, last from (
         select q.id, json_array_length(q.choices) size, q.answer, s.answer_at last, s.answered_at
         from study_states s join study_questions q on q.id = s.question_id
         where s.who = ?1 and s.tries > 0 and exists (select 1 from study_states where who = ?1 and streak < 2)
         order by s.board is ${NOW_BOARD} and s.streak < 2 desc, s.board is ${NOW_BOARD} desc, s.answered_at, random() limit ${LAP})
       order by answered_at, random()`,
    )
    .bind(who);
}

/** 모두 완료한 뒤 한 바퀴 더: 모든 칸을 '한 번 맞힘'으로 */
export async function marathonAgain(db: D1Database, who: string) {
  const { meta } = await db.prepare("update study_states set streak = 1, board = null where who = ?1 and streak is not null and not exists (select 1 from study_states where who = ?1 and streak < 2)").bind(who).run();
  if (!meta.changes) throw new HttpError(409, "아직 완료하지 않은 칸이 있어요");
}

/** 한눈에 보기에 함께 읽는 것 */
export const weekQueries = (db: D1Database, who: string) => [
  db.prepare("select no, period, json_array_length(ids) size, correct, finished_at is not null finished from study_mocks where who = ? order by no, period").bind(who),
  db
    .prepare(
      `select count(*) "all", coalesce(sum(s.streak = 2), 0) done, coalesce(${NOW_BOARD}, 0) board,
         json_group_array(s.streak order by q.freq desc, q.id) filter (where s.board = ${NOW_BOARD}) cells
       from study_states s join study_questions q on q.id = s.question_id where s.who = ?1 and s.streak is not null`,
    )
    .bind(who),
];
