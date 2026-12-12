import type { Role } from "@/lib/role";

/** 공부 모듈이 서버와 주고받는 값. 화면(src/modules/study)과 서버(src/worker/study)가 같이 쓴다 */

export interface Subject {
  id: number;
  /** 교시 (1~3) */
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
}

export interface Overview {
  subjects: Subject[];
  chapters: Chapter[];
  /** 오늘 다시 낼 문제 수 */
  due: number;
  /** 이어서 풀 묶음. 하나라도 푼 것만이고, 노트에서 본 한 문제 같은 것은 풀던 묶음을 밀어내지 않는다 */
  current: { id: string; pos: number; size: number } | null;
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
  /** 회차-영역-번호 (24-06-06) */
  id: string;
  subject: number;
  chapter: number;
  stem: string;
  box: string | null;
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
}

export type Scope = { kind: "all" } | { kind: "subject"; subject: number } | { kind: "chapter"; subject: number; chapter: number };
export type First = "new" | "wrong" | "mix";
/** 0 전체, 3 자주(3회 이상), 4 매우 자주(4회 이상) */
export type Freq = 0 | 3 | 4;

export type StartRequest =
  | { from: "pick"; scope: Scope; freq: Freq; first: First; count: number }
  | { from: "due" }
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
  | { kind: "error"; text: string; questions?: string[] };

export interface NoteQuiz {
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
  note: Note;
  memos: Record<string, string>;
}
