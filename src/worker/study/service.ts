import type { D1Database } from "@cloudflare/workers-types";
import { DONT_KNOW, type Answer, type Chapter, type Favorite, type Freq, type NotePage, type Overview, type Question, type Scope, type Session, type SessionResult, type StartRequest, type Subject } from "@/modules/study/types";
import { HttpError } from "../http";
import { koreaDate, nextReview, shuffle } from "./review";

/**
 * 공부 모듈의 읽기·쓰기. 무료 플랜의 요청당 CPU(10ms)를 아끼려고 SQL을 직접 쓰고, 세는 일은 DB에 맡긴다.
 * D1 규칙: 값은 문장당 100개까지라 목록은 JSON 하나로 넘겨 json_each로 푼다 (docs/CLOUDFLARE.md).
 */

const NOW = "strftime('%Y-%m-%d %H:%M:%f', 'now')";

/* ───────── 한눈에 보기 ───────── */

/** 풀다 만 묶음을 '이어서 풀기'로 보여 주는 기간 */
const RESUME_DAYS = 7;

type ChapterRow = Omit<Chapter, "total" | "wrong" | "hasNote"> & { t0: number; t3: number; t4: number; w0: number; w3: number; w4: number; note: number };

export async function overview(db: D1Database, who: string, now = new Date()): Promise<Overview> {
  const [subjects, chapters, mine, current] = await db.batch([
    db.prepare("select id, period, title from study_subjects order by id"),
    db
      .prepare(
        `select c.subject, c.no, c.title,
           count(q.id) t0, coalesce(sum(q.freq >= 3), 0) t3, coalesce(sum(q.freq >= 4), 0) t4,
           coalesce(sum(s.last_ok = 0), 0) w0, coalesce(sum(s.last_ok = 0 and q.freq >= 3), 0) w3, coalesce(sum(s.last_ok = 0 and q.freq >= 4), 0) w4,
           coalesce(sum(s.tries > 0), 0) seen, coalesce(sum(s.last_ok = 1), 0) "right",
           exists (select 1 from study_notes n where n.subject = c.subject and n.chapter = c.no) note
         from study_chapters c
         left join study_questions q on q.subject = c.subject and q.chapter = c.no
         left join study_states s on s.who = ? and s.question_id = q.id
         group by c.subject, c.no order by c.subject, c.no`,
      )
      .bind(who),
    db.prepare("select count(*) due from study_states where who = ? and due <= ?").bind(who, koreaDate(now)),
    db
      .prepare(
        `select id, json_array_length(results) pos, json_array_length(ids) size from study_sessions
         where who = ? and created_at >= ? and pos > 0 and pos < size order by created_at desc limit 1`,
      )
      .bind(who, new Date(now.getTime() - RESUME_DAYS * 86_400_000).toISOString().slice(0, 10)),
  ]);
  return {
    subjects: subjects.results as unknown as Subject[],
    chapters: (chapters.results as unknown as ChapterRow[]).map(({ t0, t3, t4, w0, w3, w4, note, ...c }) => ({ ...c, total: [t0, t3, t4], wrong: [w0, w3, w4], hasNote: !!note })),
    due: (mine.results as { due: number }[])[0].due,
    current: (current.results as unknown as Overview["current"][])[0] ?? null,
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

function pickQuery(db: D1Database, who: string, req: StartRequest, now: Date) {
  if (req.from === "due") return db.prepare(`${PICK} where s.due <= ? order by s.due, random()`).bind(who, koreaDate(now));
  if (req.from === "ids") return db.prepare(`${PICK} join json_each(?) j on j.value = q.id order by j.key`).bind(who, JSON.stringify(req.ids));
  const { scope, freq, first, count } = req;
  const [where, values] = inScope(scope, freq);
  if (first === "wrong") where.push("s.last_ok = 0");
  const order = first === "new" ? "coalesce(s.tries, 0) > 0, random()" : "random()";
  return db.prepare(`${PICK} where ${where.join(" and ")} order by ${order} limit ?`).bind(who, ...values, count);
}

function inScope(scope: Scope, freq: Freq): [string[], number[]] {
  const where = ["q.freq >= ?"];
  const values: number[] = [freq];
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
  const { results } = await pickQuery(db, who, req, now).all<Picked>();
  if (results.length === 0) throw new HttpError(404, "조건에 맞는 문제가 없어요");
  const orders = results.map((q) => shuffle(q.size, q.answer, q.last ?? q.answer));
  const session: Session = { id: crypto.randomUUID(), ids: results.map((q) => q.id), orders, results: [] };
  await db
    .prepare("insert into study_sessions (id, who, ids, orders, results) values (?, ?, ?, ?, '[]')")
    .bind(session.id, who, JSON.stringify(session.ids), JSON.stringify(orders.map((o) => o.join(""))))
    .run();
  return session;
}

export async function loadSession(db: D1Database, who: string, id: string): Promise<Session> {
  const row = await db
    .prepare("select ids, orders, results from study_sessions where id = ? and who = ?")
    .bind(id, who)
    .first<{ ids: string; orders: string; results: string }>();
  if (!row) throw new HttpError(404, "풀던 묶음이 없어요");
  return {
    id,
    ids: JSON.parse(row.ids),
    orders: (JSON.parse(row.orders) as string[]).map((o) => [...o].map(Number)),
    results: JSON.parse(row.results),
  };
}

/* ───────── 문제 ───────── */

type QuestionRow = Omit<Question, "choices" | "detail" | "notices" | "favorite" | "reported"> & { choices: string; detail: string | null; notices: string; favorite: number; reported: number };

/** 보낸 순서대로 */
export async function loadQuestions(db: D1Database, who: string, ids: string[]): Promise<Question[]> {
  const { results } = await db
    .prepare(
      `select q.id, q.subject, q.chapter, q.stem, q.box, q.choices, q.answer, q.explanation, q.detail, q.notices, q.freq, q.rate,
         s.favorite_at is not null favorite, s.reported_at is not null reported
       from json_each(?) j join study_questions q on q.id = j.value left join study_states s on s.who = ? and s.question_id = q.id order by j.key`,
    )
    .bind(JSON.stringify(ids), who)
    .all<QuestionRow>();
  return results.map((q) => ({
    ...q,
    choices: JSON.parse(q.choices),
    detail: q.detail && JSON.parse(q.detail),
    notices: JSON.parse(q.notices),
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
         st.stage, st.due, t.unsure, t.stage_before stageBefore, t.due_before dueBefore
       from study_questions q join study_sessions ss on ss.id = ?2 and ss.who = ?1
       left join study_states st on st.who = ?1 and st.question_id = q.id
       left join study_attempts t on t.id = ?5 and t.who = ?1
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
      db.prepare("update study_states set stage = ?, due = ? where who = ? and question_id = ?").bind(review.stage, review.due, who, a.questionId),
      db.prepare("update study_sessions set results = json_set(results, ?, json(?)) where id = ?").bind(`${at}.unsure`, String(a.unsure), a.sessionId),
    ]);
    return { ok };
  }

  // 앞 문제의 답이 아직 안 왔거나, 다른 기기에서 이미 푼 자리
  if (row.done !== a.pos) throw new HttpError(409, "풀던 묶음과 맞지 않아요");
  const review = nextReview(row, ok, a.unsure, now);
  const result: SessionResult = { id: a.questionId, ok, unsure: a.unsure, ...(a.picked === DONT_KNOW && { unknown: true }) };
  // 푼 기록이 들어갔을 때만 나머지를 고친다 (같은 답이 동시에 와도 한 번)
  const fresh = "(select json_array_length(results) from study_sessions where id = ?1) = ?2";
  await db.batch([
    db
      .prepare(
        `insert or ignore into study_attempts (id, who, question_id, picked, ok, unsure, ms, stage_before, due_before)
         select ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11 where ${fresh}`,
      )
      .bind(a.sessionId, a.pos, a.id, who, a.questionId, a.picked, ok ? 1 : 0, unsure, a.ms, row.stage, row.due),
    db
      .prepare(
        `insert into study_states (who, question_id, tries, last_ok, stage, due, answer_at) select ?3, ?4, 1, ?5, ?6, ?7, ?8 where ${fresh}
         on conflict (who, question_id) do update set tries = tries + 1, last_ok = excluded.last_ok, stage = excluded.stage, due = excluded.due, answer_at = excluded.answer_at`,
      )
      .bind(a.sessionId, a.pos, who, a.questionId, ok ? 1 : 0, review.stage, review.due, String(row.order).indexOf(String(row.answer))),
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
      `select body, (select json_group_object(line, text) from study_memos m where m.who = ? and m.subject = n.subject and m.chapter = n.chapter) memos
       from study_notes n where subject = ? and chapter = ?`,
    )
    .bind(who, subject, chapter)
    .first<{ body: string; memos: string }>();
  if (!row) throw new HttpError(404, "아직 노트가 없어요");
  return { note: JSON.parse(row.body), memos: JSON.parse(row.memos) };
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
