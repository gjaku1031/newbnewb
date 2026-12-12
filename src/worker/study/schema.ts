import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { Detail, Note, Notice, SessionResult } from "@/modules/study/types";
import { NOW } from "../db/time";

/*
 * 공부 모듈의 표. 떼어낼 수 있게 newb의 다른 표와 외래 키로 잇지 않는다.
 * 문제·해설·노트는 책 내용이라 저장소에 넣지 않는다 — 저장소 밖에서 만든 SQL로 D1에 넣는다 (tools/study).
 * who는 로그인 권한("study" | "owner") — 확인하려고 주인이 풀어 본 기록이 공부하는 사람의 기록과 섞이지 않게.
 */

export const studySubjects = sqliteTable("study_subjects", {
  id: integer("id").primaryKey(),
  period: integer("period").notNull(),
  title: text("title").notNull(),
});

export const studyChapters = sqliteTable(
  "study_chapters",
  {
    subject: integer("subject").notNull(),
    no: integer("no").notNull(),
    title: text("title").notNull(),
  },
  (t) => [primaryKey({ columns: [t.subject, t.no] })],
);

export const studyQuestions = sqliteTable(
  "study_questions",
  {
    /** 회차-영역-번호 (24-06-06) */
    id: text("id").primaryKey(),
    subject: integer("subject").notNull(),
    chapter: integer("chapter").notNull(),
    /** 최근 5회 시험 중 이 유형이 나온 횟수 */
    freq: integer("freq").notNull(),
    rate: integer("rate").notNull(),
    stem: text("stem").notNull(),
    box: text("box"),
    choices: text("choices", { mode: "json" }).$type<string[]>().notNull(),
    /** 정답의 원래 번호 (0부터) */
    answer: integer("answer").notNull(),
    /** 책의 해설 */
    explanation: text("explanation").notNull(),
    /** 새로 쓴 해설과 책 발췌 */
    detail: text("detail", { mode: "json" }).$type<Detail>(),
    /** 책의 오류와 지금 달라진 것 */
    notices: text("notices", { mode: "json" }).$type<Notice[]>().notNull().default([]),
  },
  (t) => [index("study_questions_place").on(t.subject, t.chapter)],
);

export const studyNotes = sqliteTable(
  "study_notes",
  {
    subject: integer("subject").notNull(),
    chapter: integer("chapter").notNull(),
    body: text("body", { mode: "json" }).$type<Note>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.subject, t.chapter] })],
);

/** 노트의 줄에 단 주석 */
export const studyMemos = sqliteTable(
  "study_memos",
  {
    who: text("who").notNull(),
    subject: integer("subject").notNull(),
    chapter: integer("chapter").notNull(),
    line: text("line").notNull(),
    text: text("text").notNull(),
  },
  (t) => [primaryKey({ columns: [t.who, t.subject, t.chapter, t.line] })],
);

/** 푼 기록. 풀 때마다 한 줄. 푼 직후 '헷갈려요'만 바뀔 수 있다 */
export const studyAttempts = sqliteTable("study_attempts", {
  id: text("id").primaryKey(),
  who: text("who").notNull(),
  questionId: text("question_id").notNull(),
  /** 고른 선택지의 원래 번호. -1은 '모르겠어요' (types.ts의 DONT_KNOW) */
  picked: integer("picked").notNull(),
  ok: integer("ok", { mode: "boolean" }).notNull(),
  unsure: integer("unsure", { mode: "boolean" }).notNull(),
  ms: integer("ms").notNull(),
  /** 풀기 전의 복습 단계와 날짜. '헷갈려요'를 바꾸면 여기서 다시 계산한다 */
  stageBefore: integer("stage_before"),
  dueBefore: text("due_before"),
  createdAt: text("created_at").notNull().default(NOW),
});

/** 문제마다 지금 상태. 고르기·성취도·복습이 푼 기록을 모두 세지 않게 */
export const studyStates = sqliteTable(
  "study_states",
  {
    who: text("who").notNull(),
    questionId: text("question_id").notNull(),
    /** 푼 횟수. 0이면 별만 달았거나 표시만 한 문제 */
    tries: integer("tries").notNull().default(0),
    lastOk: integer("last_ok", { mode: "boolean" }),
    /** 복습 단계. 비어 있으면 복습할 것 없음 */
    stage: integer("stage"),
    /** 다시 낼 날 (한국 날짜) */
    due: text("due"),
    /** 마지막에 정답이 놓였던 자리. 다음에는 다른 자리에 둔다 */
    answerAt: integer("answer_at"),
    favoriteAt: text("favorite_at"),
    reportedAt: text("reported_at"),
  },
  (t) => [primaryKey({ columns: [t.who, t.questionId] })],
);

export const studySessions = sqliteTable(
  "study_sessions",
  {
    id: text("id").primaryKey(),
    who: text("who").notNull(),
    ids: text("ids", { mode: "json" }).$type<string[]>().notNull(),
    /** 문제마다 선택지 순서 ("20413") */
    orders: text("orders", { mode: "json" }).$type<string[]>().notNull(),
    /** 푼 만큼 쌓인다. 길이가 곧 다음에 풀 자리 */
    results: text("results", { mode: "json" }).$type<SessionResult[]>().notNull().default([]),
    createdAt: text("created_at").notNull().default(NOW),
  },
  (t) => [index("study_sessions_when").on(t.who, t.createdAt)],
);
