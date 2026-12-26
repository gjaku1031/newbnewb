/**
 * 시험의 번호. 사회복지사 1급은 0번이고, 화면에서 올린 시험(NCS …)은 1번부터다.
 * - 과목: 시험 번호 × 100 + 과목 번호 (사회복지사 1~8, 1번 시험 101~199)
 * - 문제: x시험-과목-단원-번호 (x1-2-3-15). 사회복지사는 회차-영역-번호 (24-06-06)
 * - 기록: 로그인 권한 뒤에 시험 번호를 붙인다 ("owner:1"). 그래서 복습, 즐겨찾기, 회독 계획이 시험끼리 섞이지 않는다
 */

export const MAIN_EXAM = "사회복지사 1급";
export const SPAN = 100;

export const examOfSubject = (subject: number) => Math.floor(subject / SPAN);
export const examOfQuestion = (id: string) => Number(/^x(\d+)-/.exec(id)?.[1] ?? 0);
export const questionIdOf = (exam: number, subject: number, chapter: number, no: number) => `x${exam}-${subject}-${chapter}-${no}`;

/** 기록의 주인 (DB의 who) */
export const whoseOf = (role: string, exam: number) => (exam ? `${role}:${exam}` : role);
export const examOfWhose = (who: string) => Number(who.split(":")[1] ?? 0);
