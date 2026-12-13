import { EVE } from "./lastday";
import type { Mock, MockPart, Overview } from "./types";
import { DONT_KNOW } from "./types";

/** 마지막 주(1/10~15)의 계산. 세 회독을 끝낸 뒤에 시작한다. 규칙은 docs/STUDY_PLAN.md '마지막 주' */

/** 모의고사 1·2·3회를 보는 날 */
export const MOCK_DAYS = ["2027-01-10", "2027-01-12", "2027-01-14"];
export const WEEK_ENDS = EVE;

export interface MockStep {
  no: number;
  period: number;
  date: string;
}

const periodsOf = ({ subjects }: Pick<Overview, "subjects">) => [...new Set(subjects.map((s) => s.period))].sort();
/** 아직 채점하지 않은 첫 교시. 다 했으면 undefined */
export const periodLeft = (o: Pick<Overview, "subjects" | "mocks">, no: number) => periodsOf(o).find((p) => !o.mocks.some((m) => m.no === no && m.period === p && m.finished));

/** 다음에 볼 모의고사. 밀린 것부터이고, 하루에 다 못 한 교시는 다음 날 맨 앞에 온다. 세 벌을 다 봤으면 null */
export function nextMock(o: Pick<Overview, "subjects" | "mocks">): MockStep | null {
  for (const [i, date] of MOCK_DAYS.entries()) {
    const period = periodLeft(o, i + 1);
    if (period) return { no: i + 1, period, date };
  }
  return null;
}

/** 문제 수와 같은 분. 1교시 50문항 50분, 2·3교시 75문항 75분 */
export const limitOf = (part: Pick<MockPart, "ids">) => part.ids.length * 60_000;

/** 실제 시험의 합격선: 전체 60%, 교시마다 40% */
export const PASS = 0.6;
export const FLOOR = 0.4;

/** 채점한 한 벌의 결과 */
export function gradeMock({ parts }: Mock) {
  const answers = parts.flatMap((p) =>
    (p.marks ?? []).map((m, i) => {
      const picked = p.picks[i] ?? DONT_KNOW;
      return { id: p.ids[i], order: p.orders[i], picked, ok: picked === m.answer, period: p.period, subject: m.subject, chapter: m.chapter };
    }),
  );
  const periods = parts.filter((p) => p.marks).map((p) => {
    const mine = answers.filter((a) => a.period === p.period);
    const right = mine.filter((a) => a.ok).length;
    const over = Math.round((Date.parse(p.finishedAt!) - Date.parse(p.startedAt) - limitOf(p)) / 60_000);
    return { period: p.period, right, size: mine.length, failed: right < mine.length * FLOOR, over: Math.max(0, over) };
  });
  const places = new Map<string, typeof answers>();
  for (const a of answers) places.set(`${a.subject}-${a.chapter}`, [...(places.get(`${a.subject}-${a.chapter}`) ?? []), a]);
  // 많이 틀린 단원부터, 같으면 틀린 비율이 높은 것부터
  const weak = [...places.values()]
    .map((list) => ({ subject: list[0].subject, chapter: list[0].chapter, size: list.length, wrong: list.filter((a) => !a.ok).length }))
    .filter((c) => c.wrong)
    .sort((a, b) => b.wrong - a.wrong || b.wrong / b.size - a.wrong / a.size)
    .slice(0, 3);
  return { periods, weak, wrong: answers.filter((a) => !a.ok), right: answers.filter((a) => a.ok).length, size: answers.length };
}

/** "12:05". 지났으면 0 */
export const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
