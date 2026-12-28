import type { Mock, MockPart } from "./types";
import { DONT_KNOW } from "./types";

/** 모의고사의 계산. 날을 정해 두지 않고 마지막 주에 보고 싶을 때 본다. 규칙은 docs/STUDY_PLAN.md '마지막 주' */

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
