import type { Role } from "@/lib/role";

/** 공부 모듈이 서버와 주고받는 값. 화면(src/modules/study)과 서버(src/worker/study)가 같이 쓴다 */

export interface Subject {
  id: number;
  /** 교시 (1~3). 교시가 없는 시험이면 0 */
  period: number;
  title: string;
}

/** [전체, 최근 5회 중 3회 이상 나온 유형, 4회 이상] */
export type FreqCounts = [all: number, often: number, veryOften: number];

export interface Chapter {
  subject: number;
  no: number;
  title: string;
  /** 문제 수 */
  total: FreqCounts;
  /** 마지막에 못 맞힌(틀림·모름) 문제 수 */
  wrong: FreqCounts;
  /** 풀어 본 문제 수와, 그중 마지막에 맞힌 수 */
  seen: number;
  right: number;
  hasNote: boolean;
  /** 회독 계획: 이번 회독에서 아직 안 푼 문제 수 (계획이 없으면 0) */
  left: number;
  /** 계획을 시작할 때 이미 푼 것으로 친 문제 수. 1회독의 몫에서 뺀다 */
  before: number;
  /** 회독 계획에서 노트를 다 읽었는지, OX 퀴즈를 끝까지 했는지 */
  noteDone: boolean;
  quizDone: boolean;
}

export interface Plan {
  /** 시작한 날 (한국 날짜) */
  startedOn: string;
  /** 지금 회독 (1~2) */
  round: number;
  /** 오늘 센 문제 수. 회독마다 한 문제를 한 번만 센다 */
  doneToday: number;
  /** 오늘 먼저 낼 '다시 볼 문제' 수 */
  review: number;
}

/** 계획에서 문제를 푸는 걸음 */
export type PlanRequest = { kind: "review" } | { kind: "chapter"; subject: number; chapter: number } | { kind: "mix"; round: number; count: number };
/** 계획에서 다음에 할 것 */
export type PlanStep = PlanRequest | { kind: "note"; subject: number; chapter: number } | { kind: "quiz"; subject: number; chapter: number };

/** 화면에서 올린 시험. 사회복지사 1급은 0번이고 목록에 없다 (exams.ts) */
export interface Exam {
  no: number;
  title: string;
}

export interface Overview {
  exams: Exam[];
  /** 책장에 있는 HTML 책 수 */
  books: number;
  subjects: Subject[];
  chapters: Chapter[];
  /** 오늘 다시 낼 문제 수 */
  due: number;
  /** 서버가 본 오늘 (한국 날짜) */
  today: string;
  plan: Plan | null;
  /** 이어서 풀 묶음. 하나라도 푼 것만이고, 노트에서 본 한 문제 같은 것은 풀던 묶음을 밀어내지 않는다 */
  current: { id: string; pos: number; size: number } | null;
  /** 시작한 모의고사 교시들. finished면 correct가 맞힌 수 */
  mocks: { no: number; period: number; size: number; finished: boolean; correct: number | null }[];
  hard: Hard;
}

/** 어려운 문제 마라톤. 칸의 값은 사이를 두고 맞힌 횟수 (0 아직, 1 한 번 맞힘, 2 완료) */
export interface Hard {
  /** 한 번이라도 틀리거나 모르거나 헷갈린 문제 수와 그중 완료한 수 */
  all: number;
  done: number;
  /** 지금 판의 번호 (아직 없으면 0)와 칸들 */
  board: number;
  cells: number[];
}

/** 모의고사에서 고른 답: 몇 번째 문제(0부터) → 선택지의 원래 번호. 보낼 때 null이면 고른 것을 지운다 */
export type Picks = Record<string, number | null>;
export interface MockPart {
  period: number;
  ids: string[];
  orders: number[][];
  picks: Picks;
  startedAt: string;
  finishedAt: string | null;
  /** 채점한 뒤에만. ids와 같은 순서 */
  marks: { subject: number; chapter: number; answer: number }[] | null;
}
/** 모의고사 한 벌에서 시작한 교시들. now: 서버의 지금 (기기의 시계가 틀려도 남은 시간이 맞게) */
export interface Mock {
  now: string;
  parts: MockPart[];
}

/**
 * 책에서 옮겨 온 한 부분. 글이면 lines, 표면 head와 rows.
 * 여기와 해설·노트의 글에서 ==글==은 강조, [[c1]]은 cites의 c1을 가리키는 각주다.
 */
export interface Cite {
  book: string;
  page: number;
  title: string;
  lines?: string[];
  head?: string[];
  rows?: string[][];
}
export type Cites = Record<string, Cite>;

/** 문제나 노트에 넣는 표와 그림. alt: 그림을 못 보는 사람과 챗봇이 읽을 설명 */
export type Figure = { kind: "table"; title?: string; head: string[]; rows: string[][] } | { kind: "svg"; svg: string; alt: string };

/** 새로 쓴 해설. choices는 선택지 원래 순서 */
export interface Detail {
  why: string[];
  choices: string[];
  tip: string;
  cites: Cites;
}

/** 책이 틀렸거나 지금과 다른 곳. error는 눈에 띄는 상자, memo는 해설 끝의 작은 글 */
export type Notice = { kind: "error"; book: string; right: string } | { kind: "memo"; title: string; text: string };

export interface Question {
  /** 회차-영역-번호 (24-06-06). 올린 시험이면 x시험-과목-단원-번호 (x1-2-3-15) */
  id: string;
  subject: number;
  chapter: number;
  stem: string;
  box: string | null;
  figures: Figure[] | null;
  choices: string[];
  /** 정답의 원래 번호 (0부터) */
  answer: number;
  /** 책에 실린 해설. ①~⑤는 원래 번호 */
  explanation: string;
  detail: Detail | null;
  notices: Notice[];
  /** 최근 5회 시험 중 이 유형이 나온 횟수 */
  freq: number;
  /** 책에 실린 정답률 (%) */
  rate: number;
  favorite: boolean;
  reported: boolean;
  adds: Addition[];
}

/** '모르겠어요'를 눌렀을 때의 picked. 맞은 것으로 세지 않고, 복습은 틀린 것과 같다 */
export const DONT_KNOW = -1;

export interface SessionResult {
  id: string;
  ok: boolean;
  unsure: boolean;
  /** 찍지 않고 해설을 봤음 */
  unknown?: boolean;
}

/** 푸는 묶음. orders[i]는 ids[i]를 낼 때의 선택지 순서(원래 번호를 나열) */
export interface Session {
  id: string;
  ids: string[];
  orders: number[][];
  results: SessionResult[];
  /** 계획에서 연 묶음 */
  step?: "review" | "chapter" | "mix" | "marathon" | null;
}

export type Scope = { kind: "all" } | { kind: "subject"; subject: number } | { kind: "chapter"; subject: number; chapter: number };
export type First = "new" | "wrong" | "mix";
/** 0 전체, 3 자주(3회 이상), 4 매우 자주(4회 이상) */
export type Freq = 0 | 3 | 4;

export type StartRequest =
  | { from: "pick"; scope: Scope; freq: Freq; first: First; count: number }
  | { from: "due" }
  | { from: "plan"; step: PlanRequest }
  | { from: "marathon" }
  | { from: "ids"; ids: string[] };

export interface Answer {
  /** 푼 사람. 보낼 때 로그인한 사람과 다르면 서버가 받지 않고, 기기에 남아 있다가 그 사람이 다시 로그인하면 간다 */
  who: Role;
  /** 화면이 만든 고유 번호. 같은 답을 두 번 보내도 한 번만 남는다. unsure만 바꿔 다시 보내면 그것만 고친다 */
  id: string;
  sessionId: string;
  /** 묶음에서 몇 번째 (0부터) */
  pos: number;
  questionId: string;
  /** 고른 선택지의 원래 번호. 모르겠으면 DONT_KNOW */
  picked: number;
  unsure: boolean;
  ms: number;
}

export interface Favorite {
  id: string;
  subject: number;
  chapter: number;
  stem: string;
  freq: number;
  /** 마지막에 못 맞힘 */
  wrong: boolean;
  /** 그중 '모르겠어요' */
  unknown: boolean;
}

/** 노트의 한 덩어리. text 줄에는 주석을 달 수 있다. questions: 관련 기출 */
export type NoteLine =
  | { kind: "title"; text: string }
  | { kind: "text"; id: string; text: string; questions?: string[] }
  | { kind: "cite"; cite: string }
  | { kind: "figure"; figure: Figure }
  | { kind: "error"; text: string; questions?: string[] };

export interface NoteQuiz {
  /** 이 퀴즈가 나온 문제. 없으면 "" */
  questionId: string;
  about: string;
  text: string;
  truth: boolean;
  why: string;
}

export interface Note {
  lines: NoteLine[];
  summary: string[];
  quiz: NoteQuiz[];
  cites: Cites;
}

/** 노트와, 줄 id마다 내가 단 주석 */
export interface NotePage {
  /** 과목과 단원 (사회복지실천론 6장 …) */
  title: string;
  note: Note;
  memos: Record<string, string>;
  adds: Addition[];
}

/** 챗봇의 답을 다듬어 내가 더한 설명. 책에서 온 글과 섞이지 않게 따로 둔다 */
export interface Addition {
  id: string;
  /** 이 줄 아래에 둔다: 노트 줄의 id나 선택지의 원래 번호. null이면 맨 끝 */
  line: string | null;
  /** 넣을 때 그 줄에 적혀 있던 글 */
  lineText: string | null;
  text: string;
}
/** 더한 설명이 들어간 노트나 문제 */
export type AddPlace = { subject: number; chapter: number } | { questionId: string };
/** 더한 설명 하나의 글자 수 */
export const ADD_MAX = 1_000;

/** 책장의 HTML 책 */
export interface Book {
  id: string;
  title: string;
  parts: number;
  /** 읽던 자리. 아직 안 읽었으면 0 */
  block: number;
  percent: number;
}
