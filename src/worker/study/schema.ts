import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { Detail, Figure, Note, Notice, Picks, SessionResult } from "@/modules/study/types";
import type { LastDaySheet } from "@/modules/study/lastday";
import { NOW } from "../db/time";

/*
 * 공부 모듈의 표. 떼어낼 수 있게 newb의 다른 표와 외래 키로 잇지 않는다.
 * 문제·해설·노트는 책 내용이라 저장소에 넣지 않는다 — 저장소 밖에서 만든 SQL로 D1에 넣는다 (tools/study).
 * who는 로그인 권한("study" | "owner"). 권한이 같으면 기록도 한 벌이다.
 * 사회복지사 1급이 아닌 시험(NCS …)의 기록은 뒤에 시험 번호가 붙는다("owner:1"). 과목 번호는 시험 번호 × 100 + 과목이다 (src/modules/study/exams.ts).
 */

/** 화면에서 올린 시험. 사회복지사 1급은 0번이고 여기에 없다 */
export const studyExams = sqliteTable("study_exams", {
  no: integer("no").primaryKey(),
  title: text("title").notNull().unique(),
});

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
    /** 보기 아래의 표와 그림 */
    figures: text("figures", { mode: "json" }).$type<Figure[]>(),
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

/**
 * 챗봇의 답을 다듬어 사용자가 노트나 해설에 더한 설명. 노트에 더한 것은 subject와 chapter, 해설에 더한 것은 question_id를 적는다.
 * 노트의 줄 id는 차례대로 매긴 번호라 노트를 다시 만들면 밀린다. 그래서 줄의 글도 적어 두고 글로 찾는다 (logic.ts의 placeAdds)
 */
export const studyAdds = sqliteTable(
  "study_adds",
  {
    /** 화면이 만든 고유 번호. 같은 것을 두 번 보내도 한 번만 남는다 */
    id: text("id").primaryKey(),
    who: text("who").notNull(),
    subject: integer("subject"),
    chapter: integer("chapter"),
    questionId: text("question_id"),
    /** 노트 줄의 id나 선택지의 원래 번호. 비어 있으면 맨 끝 */
    line: text("line"),
    /** 넣을 때 그 줄에 적혀 있던 글 */
    lineText: text("line_text"),
    text: text("text").notNull(),
    createdAt: text("created_at").notNull().default(NOW),
  },
  (t) => [index("study_adds_note").on(t.who, t.subject, t.chapter), index("study_adds_question").on(t.who, t.questionId)],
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
  /** 헷갈리지 않았을 때의 streak. '헷갈려요'를 껐을 때 되돌린다 */
  streak: integer("streak"),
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
    /** 마지막에 정답이 놓였던 자리. 다음에는 다른 자리에 둔다. 푼 적이 있는데 비어 있으면 풀지 않고 빼 둔 문제 */
    answerAt: integer("answer_at"),
    favoriteAt: text("favorite_at"),
    reportedAt: text("reported_at"),
    /** 마지막으로 푼 회독 (study_plans.round). 계획을 시작하기 전에 푼 것은 비어 있다 */
    round: integer("round"),
    /** 그 회독에서 처음 푼 날 (한국 날짜) */
    roundOn: text("round_on"),
    /** 틀리거나 모르거나 헷갈린 뒤로 사이를 두고 맞힌 횟수 (0~2). 그런 적이 없으면 비어 있다 */
    streak: integer("streak"),
    answeredAt: text("answered_at"),
    /** 옛 마라톤의 판 번호. 지금은 쓰지 않는다 */
    board: integer("board"),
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
    /** 회독 계획이나 마라톤에서 연 묶음이면 그 걸음 */
    step: text("step").$type<"review" | "chapter" | "marathon">(),
  },
  (t) => [index("study_sessions_when").on(t.who, t.createdAt)],
);

/** 회독 계획. 날마다의 몫은 시작한 날에서 계산한다 (src/modules/study/plan.ts) */
export const studyPlans = sqliteTable("study_plans", {
  who: text("who").primaryKey(),
  /** 한국 날짜 */
  startedOn: text("started_on").notNull(),
  /** 지금 회독. 지금 계획은 한 번뿐이라 늘 1이다 */
  round: integer("round").notNull().default(1),
  /** 계획을 다시 시작할 때 이미 푼 문제 수 {"과목-단원": 수}. 날마다의 몫에서 뺀다. 처음 시작한 계획은 비어 있다 */
  before: text("before", { mode: "json" }).$type<Record<string, number>>(),
});

/** 계획의 1회독에서 단원의 노트를 다 읽은 날과 OX 퀴즈를 끝낸 날 (한국 날짜) */
export const studySteps = sqliteTable(
  "study_steps",
  {
    who: text("who").notNull(),
    subject: integer("subject").notNull(),
    chapter: integer("chapter").notNull(),
    noteOn: text("note_on"),
    quizOn: text("quiz_on"),
  },
  (t) => [primaryKey({ columns: [t.who, t.subject, t.chapter] })],
);

/** 모의고사 한 교시. 시계는 시작한 때부터 가고, 채점하면 푼 기록(study_attempts)으로도 남는다 */
export const studyMocks = sqliteTable(
  "study_mocks",
  {
    who: text("who").notNull(),
    /** 몇 번째 모의고사 (1~3) */
    no: integer("no").notNull(),
    period: integer("period").notNull(),
    ids: text("ids", { mode: "json" }).$type<string[]>().notNull(),
    orders: text("orders", { mode: "json" }).$type<string[]>().notNull(),
    picks: text("picks", { mode: "json" }).$type<Picks>().notNull().default({}),
    startedAt: text("started_at").notNull(),
    finishedAt: text("finished_at"),
    /** 맞힌 수 */
    correct: integer("correct"),
  },
  (t) => [primaryKey({ columns: [t.who, t.no, t.period] })],
);

/** 시험 전날 '이것만 봐'에서 외웠다고 한 줄. 줄의 글은 따로 넣는 자료이고 여기에는 id만 둔다 */
export const studyLearned = sqliteTable(
  "study_learned",
  { who: text("who").notNull(), line: text("line").notNull(), at: text("at").notNull().default(NOW) },
  (t) => [primaryKey({ columns: [t.who, t.line] })],
);

/** 따로 만들어 넣는 한 덩어리 글. 지금은 시험 전날 '이것만 봐'(id = lastday) 하나 */
export const studySheets = sqliteTable("study_sheets", {
  id: text("id").primaryKey(),
  body: text("body", { mode: "json" }).$type<LastDaySheet>().notNull(),
});

/** 화면에서 올린 HTML 책. 챗봇이 찾아보는 이론 책(books)과는 다르다 */
export const studyBooks = sqliteTable("study_books", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  parts: integer("parts").notNull(),
  addedAt: text("added_at").notNull().default(NOW),
});

/** 책의 글자를 나눈 조각. 책보다 먼저 들어온다. 짝이 없는 조각은 다음 책을 올릴 때 지운다 */
export const studyBookParts = sqliteTable(
  "study_book_parts",
  {
    book: text("book").notNull(),
    part: integer("part").notNull(),
    createdAt: text("created_at").notNull().default(NOW),
    text: text("text").notNull(),
  },
  (t) => [primaryKey({ columns: [t.book, t.part] })],
);

/** 읽던 자리: 몇 번째 문단인지와 몇 %인지 */
export const studyBookPlaces = sqliteTable(
  "study_book_places",
  {
    who: text("who").notNull(),
    book: text("book").notNull(),
    block: integer("block").notNull(),
    percent: integer("percent").notNull(),
    at: text("at").notNull().default(NOW),
  },
  (t) => [primaryKey({ columns: [t.who, t.book] })],
);
