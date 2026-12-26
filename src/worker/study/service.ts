import type { D1Database } from "@cloudflare/workers-types";
import { DONT_KNOW, type Addition, type AddPlace, type Answer, type Chapter, type Favorite, type Freq, type NotePage, type Overview, type PlanRequest, type Question, type Scope, type Session, type SessionResult, type StartRequest, type Subject } from "@/modules/study/types";
import { examOfWhose, SPAN } from "@/modules/study/exams";
import { HttpError } from "../http";
import { marathonQuery, weekQueries } from "./lastWeek";
import { koreaDate, nextReview, shuffle } from "./review";
import { nextStreak } from "./streak";

/**
 * 공부 모듈의 읽기·쓰기. 무료 플랜의 요청당 CPU(10ms)를 아끼려고 SQL을 직접 쓰고, 세는 일은 DB에 맡긴다.
 * who는 누구의 어느 시험 기록인지다 (exams.ts의 whoseOf). 과목과 문제는 그 시험의 것만 본다.
 * D1 규칙: 값은 문장당 100개까지라 목록은 JSON 하나로 넘겨 json_each로 푼다 (docs/CLOUDFLARE.md).
 */

const NOW = "strftime('%Y-%m-%d %H:%M:%f', 'now')";

/** 이 기록이 속한 시험의 과목 번호 (처음과 끝) */
const subjectsOf = (who: string) => [examOfWhose(who) * SPAN, examOfWhose(who) * SPAN + SPAN - 1] as const;
/** 회독 계획은 사회복지사 1급에만 있다 */
const MAIN = `q.subject < ${SPAN}`;

/* ───────── 한눈에 보기 ───────── */

/** 회독 계획이 도는 동안 하루에 내는 '다시 볼 문제'. 나머지는 다음 회독이 다시 보여 준다 */
const REVIEWS_A_DAY = 20;

/** 한국 날짜의 0시를 DB의 시각(UTC)으로 */
const startOfDay = (date: string) => new Date(Date.parse(date) - 9 * 3_600_000).toISOString().slice(0, 19).replace("T", " ");

/**
 * 오늘 더 낼 '다시 볼 문제' 수 (?1 사람, ?2 오늘, ?3 오늘 0시. study_plans를 p로 읽는 조회 안에서).
 * 이번 회독에서 아직 안 푼 문제는 오늘 몫의 맨 앞에 나오므로 여기서는 뺀다 — 하루에 두 번 나오지 않게.
 */
const REVIEW_DUE = "s.who = ?1 and s.due <= ?2 and s.round >= p.round";
const REVIEWS = `max(0, min(${REVIEWS_A_DAY} - (select coalesce(sum(json_array_length(results)), 0) from study_sessions where who = ?1 and created_at >= ?3 and step = 'review'),
  (select count(*) from study_states s where ${REVIEW_DUE})))`;

/** 풀다 만 묶음을 '이어서 풀기'로 보여 주는 기간 */
const RESUME_DAYS = 7;

type ChapterRow = Omit<Chapter, "total" | "wrong" | "hasNote" | "noteDone" | "quizDone"> & { noteOn: string | null; quizOn: string | null; t0: number; t3: number; t4: number; w0: number; w3: number; w4: number; note: number };

export async function overview(db: D1Database, who: string, now = new Date()): Promise<Overview> {
  const today = koreaDate(now);
  const [subjects, chapters, mine, current, plans, extra, mocks, hard] = await db.batch([
    db.prepare("select id, period, title from study_subjects where id between ? and ? order by id").bind(...subjectsOf(who)),
    db
      .prepare(
        `select c.subject, c.no, c.title,
           count(q.id) t0, coalesce(sum(q.freq >= 3), 0) t3, coalesce(sum(q.freq >= 4), 0) t4,
           coalesce(sum(s.last_ok = 0), 0) w0, coalesce(sum(s.last_ok = 0 and q.freq >= 3), 0) w3, coalesce(sum(s.last_ok = 0 and q.freq >= 4), 0) w4,
           coalesce(sum(s.tries > 0), 0) seen, coalesce(sum(s.last_ok = 1), 0) "right",
           coalesce(sum(q.id is not null and coalesce(s.round, 0) < p.round), 0) "left", coalesce(p.before ->> ('$."' || c.subject || '-' || c.no || '"'), 0) before, t.note_on noteOn, t.quiz_on quizOn,
           exists (select 1 from study_notes n where n.subject = c.subject and n.chapter = c.no) note
         from study_chapters c
         left join study_questions q on q.subject = c.subject and q.chapter = c.no
         left join study_states s on s.who = ?1 and s.question_id = q.id
         left join study_plans p on p.who = ?1
         left join study_steps t on t.who = ?1 and t.subject = c.subject and t.chapter = c.no
         where c.subject between ?2 and ?3
         group by c.subject, c.no order by c.subject, c.no`,
      )
      .bind(who, ...subjectsOf(who)),
    db.prepare("select count(*) due from study_states where who = ? and due <= ?").bind(who, today),
    db
      .prepare(
        `select id, json_array_length(results) pos, json_array_length(ids) size from study_sessions
         where who = ? and step is null and created_at >= ? and pos > 0 and pos < size order by created_at desc limit 1`,
      )
      .bind(who, new Date(now.getTime() - RESUME_DAYS * 86_400_000).toISOString().slice(0, 10)),
    db
      .prepare(`select started_on startedOn, round, (select count(*) from study_states where who = ?1 and round_on = ?2) doneToday, ${REVIEWS} review from study_plans p where who = ?1`)
      .bind(who, today, startOfDay(today)),
    db.prepare("select (select json_group_array(json_object('no', no, 'title', title) order by no) from study_exams) exams, (select count(*) from study_books) books"),
    ...weekQueries(db, who),
  ]);
  const { cells, ...marathon } = (hard.results as (Omit<Overview["hard"], "cells"> & { cells: string })[])[0];
  const { exams, books } = (extra.results as { exams: string; books: number }[])[0];
  return {
    today,
    exams: JSON.parse(exams),
    books,
    plan: (plans.results as unknown as Overview["plan"][])[0] ?? null,
    subjects: subjects.results as unknown as Subject[],
    chapters: (chapters.results as unknown as ChapterRow[]).map(({ t0, t3, t4, w0, w3, w4, note, noteOn, quizOn, ...c }) => ({ ...c, total: [t0, t3, t4], wrong: [w0, w3, w4], hasNote: !!note, noteDone: !!noteOn, quizDone: !!quizOn })),
    due: (mine.results as { due: number }[])[0].due,
    current: (current.results as unknown as Overview["current"][])[0] ?? null,
    mocks: (mocks.results as (Omit<Overview["mocks"][number], "finished"> & { finished: number })[]).map((m) => ({ ...m, finished: !!m.finished })),
    hard: { ...marathon, cells: JSON.parse(cells) },
  };
}

/* ───────── 묶음 만들기 ───────── */

interface Picked {
  id: string;
  size: number;
  answer: number;
  last: number | null;
}

const PICK = `select q.id, json_array_length(q.choices) size, q.answer, s.answer_at last
  from study_questions q left join study_states s on s.who = ? and s.question_id = q.id`;

/** 계획의 걸음마다 낼 문제. 늘 지금 남은 것에서 고르므로 풀다 만 묶음이나 다른 기기에서 푼 것을 다시 내지 않는다 */
function planQuery(db: D1Database, who: string, step: PlanRequest, now: Date) {
  const today = koreaDate(now);
  const from = `${PICK.replace("s.who = ?", "s.who = ?1")} join study_plans p on p.who = ?1`;
  if (step.kind === "review") return db.prepare(`${from} where ${REVIEW_DUE} order by s.due, random() limit (select ${REVIEWS} from study_plans p where who = ?1)`).bind(who, today, startOfDay(today));
  const left = "coalesce(s.round, 0) < p.round";
  const due = "coalesce(s.due <= ?2, 0) desc";
  if (step.kind === "chapter") return db.prepare(`${from} where ${left} and q.subject = ?3 and q.chapter = ?4 order by ${due}, q.freq desc, random()`).bind(who, today, step.subject, step.chapter);
  // 오늘 푼 것은 맨 뒤로, 앞 사흘 안에 푼 것도 뒤로. 마지막 회독이라 못 맞힌 문제와 자주 나온 유형이 앞
  return db.prepare(`${from} where ${left} and ${MAIN} and p.round = ?3 order by coalesce(s.round_on = ?2, 0), coalesce(s.round_on >= ?4, 0), ${due}, coalesce(s.last_ok, 0), q.freq >= 3 desc, random() limit ?5`).bind(who, today, step.round, koreaDate(now, -2), step.count);
}

/** 앞 회독을 다 풀었으면 다음 회독으로. 두 기기에서 함께 눌러도 한 번만 오른다 */
const nextRound = (db: D1Database, who: string, round: number) =>
  db
    .prepare(
      `update study_plans set round = ?2 where who = ?1 and round = ?2 - 1
       and not exists (select 1 from study_questions q left join study_states s on s.who = ?1 and s.question_id = q.id where ${MAIN} and coalesce(s.round, 0) < ?2 - 1)`,
    )
    .bind(who, round)
    .run();

function pickQuery(db: D1Database, who: string, req: Exclude<StartRequest, { from: "marathon" }>, now: Date) {
  if (req.from === "plan") return planQuery(db, who, req.step, now);
  if (req.from === "due") return db.prepare(`${PICK} where s.due <= ? order by s.due, random()`).bind(who, koreaDate(now));
  if (req.from === "ids") return db.prepare(`${PICK} join json_each(?) j on j.value = q.id order by j.key`).bind(who, JSON.stringify(req.ids));
  const { scope, freq, first, count } = req;
  const [where, values] = inScope(who, scope, freq);
  if (first === "wrong") where.push("s.last_ok = 0");
  const order = first === "new" ? "coalesce(s.tries, 0) > 0, random()" : "random()";
  return db.prepare(`${PICK} where ${where.join(" and ")} order by ${order} limit ?`).bind(who, ...values, count);
}

function inScope(who: string, scope: Scope, freq: Freq): [string[], number[]] {
  const where = ["q.freq >= ?", "q.subject between ? and ?"];
  const values: number[] = [freq, ...subjectsOf(who)];
  if (scope.kind !== "all") {
    where.push("q.subject = ?");
    values.push(scope.subject);
  }
  if (scope.kind === "chapter") {
    where.push("q.chapter = ?");
    values.push(scope.chapter);
  }
  return [where, values];
}

export async function startSession(db: D1Database, who: string, req: StartRequest, now = new Date()): Promise<Session> {
  const step = req.from === "plan" ? req.step : null;
  if (step?.kind === "mix" && step.round > 1) await nextRound(db, who, step.round);
  const { results } = await (req.from === "marathon" ? await marathonQuery(db, who) : pickQuery(db, who, req, now)).all<Picked>();
  if (results.length === 0) throw new HttpError(404, "조건에 맞는 문제가 없어요");
  const orders = results.map((q) => shuffle(q.size, q.answer, q.last ?? q.answer));
  const session: Session = { id: crypto.randomUUID(), ids: results.map((q) => q.id), orders, results: [], step: req.from === "marathon" ? "marathon" : (step?.kind ?? null) };
  await db
    .prepare("insert into study_sessions (id, who, ids, orders, results, step) values (?, ?, ?, ?, '[]', ?)")
    .bind(session.id, who, JSON.stringify(session.ids), JSON.stringify(orders.map((o) => o.join(""))), session.step)
    .run();
  return session;
}

export async function loadSession(db: D1Database, who: string, id: string): Promise<Session> {
  const row = await db
    .prepare("select ids, orders, results, step from study_sessions where id = ? and who = ?")
    .bind(id, who)
    .first<{ ids: string; orders: string; results: string; step: Session["step"] }>();
  if (!row) throw new HttpError(404, "풀던 묶음이 없어요");
  return {
    id,
    ids: JSON.parse(row.ids),
    orders: (JSON.parse(row.orders) as string[]).map((o) => [...o].map(Number)),
    results: JSON.parse(row.results),
    step: row.step,
  };
}

/* ───────── 회독 계획 ───────── */

/** 누른 날이 시작일이다. 이미 있으면 그대로 둔다 */
export const startPlan = (db: D1Database, who: string, now = new Date()) =>
  db.prepare("insert or ignore into study_plans (who, started_on) values (?, ?)").bind(who, koreaDate(now)).run().then(() => {});

/** 잘못 누른 시작을 되돌린다. 한 문제라도 셌으면 되돌리지 않는다 */
export async function cancelPlan(db: D1Database, who: string) {
  const unused = "not exists (select 1 from study_states where who = ?1 and round is not null)";
  const [, { meta }] = await db.batch([
    db.prepare(`delete from study_steps where who = ?1 and ${unused}`).bind(who),
    db.prepare(`delete from study_plans where who = ?1 and ${unused}`).bind(who),
  ]);
  if (!meta.changes) throw new HttpError(409, "이미 시작한 계획이에요");
}

/** 1회독에서 노트를 다 읽었거나 OX 퀴즈를 끝냄 */
export const finishStep = (db: D1Database, who: string, s: { subject: number; chapter: number; kind: "note" | "quiz" }, now = new Date()) => {
  const column = s.kind === "note" ? "note_on" : "quiz_on";
  return db
    .prepare(`insert into study_steps (who, subject, chapter, ${column}) values (?, ?, ?, ?) on conflict (who, subject, chapter) do update set ${column} = coalesce(${column}, excluded.${column})`)
    .bind(who, s.subject, s.chapter, koreaDate(now))
    .run()
    .then(() => {});
};

/* ───────── 문제 ───────── */

type QuestionRow = Omit<Question, "choices" | "detail" | "notices" | "figures" | "adds" | "favorite" | "reported"> & { choices: string; detail: string | null; notices: string; figures: string | null; adds: string; favorite: number; reported: number };

/** 더한 설명을 넣은 순서대로 모은 JSON */
const addsOf = (where: string) =>
  `(select json_group_array(json_object('id', id, 'line', line, 'lineText', line_text, 'text', text)) from (select * from study_adds where who = ${where} order by created_at, id)) adds`;

/** 보낸 순서대로 */
export async function loadQuestions(db: D1Database, who: string, ids: string[]): Promise<Question[]> {
  const { results } = await db
    .prepare(
      `select q.id, q.subject, q.chapter, q.stem, q.box, q.choices, q.answer, q.explanation, q.detail, q.notices, q.figures, q.freq, q.rate,
         s.favorite_at is not null favorite, s.reported_at is not null reported, ${addsOf("?2 and question_id = q.id")}
       from json_each(?1) j join study_questions q on q.id = j.value left join study_states s on s.who = ?2 and s.question_id = q.id order by j.key`,
    )
    .bind(JSON.stringify(ids), who)
    .all<QuestionRow>();
  return results.map((q) => ({
    ...q,
    choices: JSON.parse(q.choices),
    detail: q.detail && JSON.parse(q.detail),
    notices: JSON.parse(q.notices),
    figures: q.figures && JSON.parse(q.figures),
    adds: JSON.parse(q.adds),
    favorite: !!q.favorite,
    reported: !!q.reported,
  }));
}

/* ───────── 채점 ───────── */

interface AnswerRow {
  answer: number;
  asked: string | null;
  order: string;
  done: number;
  stage: number | null;
  due: string | null;
  /** 이미 받은 답이면 그때의 '헷갈려요'와 풀기 전 복습 상태 */
  unsure: number | null;
  stageBefore: number | null;
  dueBefore: string | null;
  /** 헷갈리지 않았을 때의 streak (이미 받은 답이면 그때 것) */
  streakIfSure: number | null;
  streak: number | null;
  answeredAt: string | null;
  round: number | null;
  roundOn: string | null;
  /** 계획의 지금 회독. 계획이 없으면 비어 있다 */
  planRound: number | null;
}

/**
 * 답 하나를 남긴다. 화면은 인터넷이 끊기면 같은 답(id)을 다시 보내므로 몇 번을 받아도 한 번만 남는다.
 * 다음 문제로 넘어가기 전에 '헷갈려요'만 바꿔 다시 보내면 그 값과 복습 날짜를 고친다.
 */
export async function saveAnswer(db: D1Database, who: string, a: Answer, now = new Date()): Promise<{ ok: boolean }> {
  // D1은 숫자를 실수(0.0)로 넘기므로 JSON 경로는 글자로 만들어 넘긴다
  const at = `$[${a.pos}]`;
  const row = await db
    .prepare(
      `select q.answer, ss.ids ->> ?3 asked, ss.orders ->> ?3 "order", json_array_length(ss.results) done,
         st.stage, st.due, t.unsure, t.stage_before stageBefore, t.due_before dueBefore, t.streak streakIfSure,
         st.streak, st.answered_at answeredAt, st.round, st.round_on roundOn, p.round planRound
       from study_questions q join study_sessions ss on ss.id = ?2 and ss.who = ?1
       left join study_states st on st.who = ?1 and st.question_id = q.id
       left join study_attempts t on t.id = ?5 and t.who = ?1
       left join study_plans p on p.who = ?1
       where q.id = ?4`,
    )
    .bind(who, a.sessionId, at, a.questionId, a.id)
    .first<AnswerRow>();
  if (!row || row.asked !== a.questionId) throw new HttpError(409, "풀던 묶음과 맞지 않아요");
  const ok = row.answer === a.picked;
  const unsure = a.unsure ? 1 : 0;

  if (row.unsure !== null) {
    if (row.unsure === unsure || row.done !== a.pos + 1) return { ok };
    const review = nextReview({ stage: row.stageBefore, due: row.dueBefore }, ok, a.unsure, now);
    await db.batch([
      db.prepare("update study_attempts set unsure = ? where id = ?").bind(unsure, a.id),
      db.prepare("update study_states set stage = ?, due = ?, streak = ? where who = ? and question_id = ?").bind(review.stage, review.due, a.unsure ? 0 : row.streakIfSure, who, a.questionId),
      db.prepare("update study_sessions set results = json_set(results, ?, json(?)) where id = ?").bind(`${at}.unsure`, String(a.unsure), a.sessionId),
    ]);
    return { ok };
  }

  // 앞 문제의 답이 아직 안 왔거나, 다른 기기에서 이미 푼 자리
  if (row.done !== a.pos) throw new HttpError(409, "풀던 묶음과 맞지 않아요");
  const review = nextReview(row, ok, a.unsure, now);
  const result: SessionResult = { id: a.questionId, ok, unsure: a.unsure, ...(a.picked === DONT_KNOW && { unknown: true }) };
  // 푼 기록이 들어갔을 때만 나머지를 고친다 (같은 답이 동시에 와도 한 번)
  const streak = nextStreak(row, ok, now);
  // 회독마다 한 번만 센다. 어디서 풀었든, 모르겠다고 했든 같다
  const counts = row.planRound !== null && (row.round ?? 0) < row.planRound;
  const [round, roundOn] = counts ? [row.planRound, koreaDate(now)] : [row.round, row.roundOn];
  const fresh = "(select json_array_length(results) from study_sessions where id = ?1) = ?2";
  await db.batch([
    db
      .prepare(
        `insert or ignore into study_attempts (id, who, question_id, picked, ok, unsure, ms, stage_before, due_before, streak)
         select ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12 where ${fresh}`,
      )
      .bind(a.sessionId, a.pos, a.id, who, a.questionId, a.picked, ok ? 1 : 0, unsure, a.ms, row.stage, row.due, streak),
    db
      .prepare(
        `insert into study_states (who, question_id, tries, last_ok, stage, due, answer_at, round, round_on, streak, answered_at) select ?3, ?4, 1, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12 where ${fresh}
         on conflict (who, question_id) do update set tries = tries + 1, last_ok = excluded.last_ok, stage = excluded.stage, due = excluded.due, answer_at = excluded.answer_at,
           round = excluded.round, round_on = excluded.round_on, streak = excluded.streak, answered_at = excluded.answered_at`,
      )
      .bind(a.sessionId, a.pos, who, a.questionId, ok ? 1 : 0, review.stage, review.due, String(row.order).indexOf(String(row.answer)), round, roundOn, a.unsure ? 0 : streak, now.toISOString()),
    db.prepare("update study_sessions set results = json_insert(results, '$[#]', json(?3)) where id = ?1 and json_array_length(results) = ?2").bind(a.sessionId, a.pos, JSON.stringify(result)),
  ]);
  return { ok };
}

/* ───────── 즐겨찾기와 표시 ───────── */

async function mark(db: D1Database, who: string, questionId: string, column: "favorite_at" | "reported_at", on: boolean) {
  const { meta } = await db
    .prepare(
      `insert into study_states (who, question_id, ${column}) select ?, id, case when ? then ${NOW} end from study_questions where id = ?
       on conflict (who, question_id) do update set ${column} = excluded.${column}`,
    )
    .bind(who, on ? 1 : 0, questionId)
    .run();
  if (meta.changes === 0) throw new HttpError(404, "없는 문제예요");
}

export const setFavorite = (db: D1Database, who: string, questionId: string, on: boolean) => mark(db, who, questionId, "favorite_at", on);
export const setReported = (db: D1Database, who: string, questionId: string, on: boolean) => mark(db, who, questionId, "reported_at", on);

/** 최근 담은 순 */
export async function favorites(db: D1Database, who: string): Promise<Favorite[]> {
  const { results } = await db
    .prepare(
      // max()와 함께 고른 picked는 마지막 기록의 것이다 (SQLite)
      `select q.id, q.subject, q.chapter, q.stem, q.freq, coalesce(s.last_ok = 0, 0) wrong, coalesce(s.last_ok = 0 and a.picked = ?2, 0) unknown
       from study_states s join study_questions q on q.id = s.question_id
       left join (select question_id, picked, max(created_at) from study_attempts where who = ?1 group by question_id) a on a.question_id = s.question_id
       where s.who = ?1 and s.favorite_at is not null order by s.favorite_at desc`,
    )
    .bind(who, DONT_KNOW)
    .all<Omit<Favorite, "wrong" | "unknown"> & { wrong: number; unknown: number }>();
  return results.map((f) => ({ ...f, wrong: !!f.wrong, unknown: !!f.unknown }));
}

/* ───────── 정리 노트 ───────── */

export async function loadNote(db: D1Database, who: string, subject: number, chapter: number): Promise<NotePage> {
  const row = await db
    .prepare(
      `select body, (select s.title || ' ' || c.no || '장 ' || c.title from study_chapters c join study_subjects s on s.id = c.subject where c.subject = n.subject and c.no = n.chapter) title,
         (select json_group_object(line, text) from study_memos m where m.who = ?1 and m.subject = n.subject and m.chapter = n.chapter) memos,
         ${addsOf("?1 and subject = n.subject and chapter = n.chapter")}
       from study_notes n where n.subject = ?2 and n.chapter = ?3`,
    )
    .bind(who, subject, chapter)
    .first<{ body: string; title: string | null; memos: string; adds: string }>();
  if (!row) throw new HttpError(404, "아직 노트가 없어요");
  return { title: row.title ?? "", note: JSON.parse(row.body), memos: JSON.parse(row.memos), adds: JSON.parse(row.adds) };
}

/** 빈 글이면 지운다 */
export async function saveMemo(db: D1Database, who: string, m: { subject: number; chapter: number; line: string; text: string }) {
  const key = [who, m.subject, m.chapter, m.line] as const;
  if (!m.text) return void (await db.prepare("delete from study_memos where who = ? and subject = ? and chapter = ? and line = ?").bind(...key).run());
  const { meta } = await db
    .prepare(
      `insert into study_memos (who, subject, chapter, line, text) select ?1, ?2, ?3, ?4, ?5
       where exists (select 1 from study_notes, json_each(body, '$.lines') l where subject = ?2 and chapter = ?3 and l.value ->> 'id' = ?4)
       on conflict (who, subject, chapter, line) do update set text = excluded.text`,
    )
    .bind(...key, m.text)
    .run();
  if (meta.changes === 0) throw new HttpError(404, "없는 줄이에요");
}

/* ───────── 내가 더한 설명 ───────── */

/** 노트나 문제 하나에 더할 수 있는 개수 */
const ADDS_A_PLACE = 50;

/**
 * 노트나 해설에 설명을 더한다. 원본은 건드리지 않는다.
 * 미리보기에서 본 줄이 지금도 그 글일 때만 넣는다: 그사이 노트를 다시 넣었으면 다른 줄에 붙을 수 있다.
 */
export async function addAddition(db: D1Database, who: string, a: { id: string; to: AddPlace; line: { id: string; text: string } | null; text: string }): Promise<Addition> {
  const values = [a.id, who, a.line?.id ?? null, a.line?.text ?? null, a.text] as const;
  const added = (columns: string, place: string, from: string, line: string, mine: string) =>
    `insert into study_adds (id, who, line, line_text, text, ${columns}) select ?1, ?2, ?3, ?4, ?5, ${place} from ${from}
     and (?3 is null or exists (select 1 from ${line})) and (select count(*) from study_adds where who = ?2 and ${mine}) < ${ADDS_A_PLACE} on conflict (id) do nothing`;
  const statement =
    "questionId" in a.to
      ? db.prepare(added("question_id", "?6", "study_questions q where q.id = ?6", "json_each(q.choices) l where l.key = cast(?3 as integer) and l.value = ?4", "question_id = ?6")).bind(...values, a.to.questionId)
      : db
          .prepare(added("subject, chapter", "?6, ?7", "study_notes n where n.subject = ?6 and n.chapter = ?7", "json_each(n.body, '$.lines') l where l.value ->> 'id' = ?3 and l.value ->> 'text' = ?4", "subject = ?6 and chapter = ?7"))
          .bind(...values, a.to.subject, a.to.chapter);
  const { meta } = await statement.run();
  // 답을 받지 못해 다시 보낸 것이면 이미 들어 있다
  if (!meta.changes && !(await db.prepare("select 1 from study_adds where id = ? and who = ?").bind(a.id, who).first())) throw new HttpError(409, `넣을 자리가 바뀌었거나 이미 ${ADDS_A_PLACE}개를 넣었어요. 다시 물어봐 주세요.`);
  return { id: a.id, line: values[2], lineText: values[3], text: a.text };
}

/** 빈 글이면 지운다 */
export async function editAddition(db: D1Database, who: string, { id, text }: { id: string; text: string }) {
  if (!text) return void (await db.prepare("delete from study_adds where id = ? and who = ?").bind(id, who).run());
  const { meta } = await db.prepare("update study_adds set text = ? where id = ? and who = ?").bind(text, id, who).run();
  if (!meta.changes) throw new HttpError(404, "이미 지운 설명이에요");
}
