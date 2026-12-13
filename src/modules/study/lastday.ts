/** 시험 전날 '이것만 봐'의 모양과 날짜. 규칙은 docs/STUDY_PLAN.md '이것만 봐' */

export const EVE = "2027-01-15";
export const EXAM = "2027-01-16";
/** 이날 밤까지의 기록으로 '끝까지 틀린 것'을 정한다 (한국 시간 1월 15일 0시) */
export const CUTOFF = "2027-01-14 15:00:00";
export const MINE_MAX = 40;

/** 따로 넣는 자료. text의 ==글==은 가리고 떠올릴 낱말이다 */
export interface LastDaySheet {
  subjects: { subject: number; lines: { id: string; chapter: number; text: string }[] }[];
  tables: { title: string; head: string[]; rows: { id: string; cells: string[] }[] }[];
}

/** 끝까지 틀린 문제 하나 */
export interface Missed {
  id: string;
  subject: number;
  stem: string;
  box: string | null;
  answer: string;
  tip: string | null;
}

export interface LastDay {
  /** 서버가 이 목록을 읽은 때 */
  at: string;
  sheet: LastDaySheet | null;
  missed: Missed[];
  /** 외웠다고 한 줄의 id */
  learned: string[];
}

/** 줄의 id: 과목 줄 s3-12, 표 줄 t2-4, 문제 q-24-01-01 */
export const LINE_ID = /^(s[1-8]-\d{1,2}|t\d{1,2}-\d{1,2}|q-\d{2}-\d{2}-\d{2})$/;

/** 글을 보이는 조각과 가릴 조각으로 */
export const pieces = (text: string) =>
  text
    .split(/==(.+?)==/)
    .map((part, i) => ({ text: part, hidden: i % 2 === 1 }))
    .filter((p) => p.text);
