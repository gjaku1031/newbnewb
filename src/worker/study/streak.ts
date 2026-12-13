/** 이 안에 다시 맞힌 것은 사이를 두고 맞힌 것으로 치지 않는다 */
const APART_MS = 3 * 60_000;

/** 못 맞힌 뒤로 사이를 두고 맞힌 횟수. 못 맞힌 적이 없으면 null */
export function nextStreak(before: { streak: number | null; answeredAt: string | null }, ok: boolean, now: Date) {
  if (!ok) return 0;
  if (before.streak === null || now.getTime() - Date.parse(before.answeredAt ?? "") < APART_MS) return before.streak;
  return Math.min(2, before.streak + 1);
}
