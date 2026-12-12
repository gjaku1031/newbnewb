/** 복습 날짜와 선택지 순서 정하기 (DB를 모르는 계산만) */

/** 한국 날짜 YYYY-MM-DD. days일 뒤 */
export const koreaDate = (now: Date, days = 0) => new Date(now.getTime() + (9 * 60 + days * 24 * 60) * 60_000).toISOString().slice(0, 10);

/** 틀리거나 헷갈린 문제를 다시 내는 간격(일) */
const GAPS = [1, 3, 7];

/**
 * 푼 뒤의 복습 단계와 날짜.
 * - 틀렸거나 헷갈렸으면 처음부터 (내일)
 * - 복습할 날이 되어 맞혔으면 다음 간격, 마지막까지 맞혔으면 끝
 * - 복습할 날 전에 맞힌 것은 그대로 둔다 (연달아 풀어 한꺼번에 끝나지 않게)
 */
export function nextReview(before: { stage: number | null; due: string | null }, ok: boolean, unsure: boolean, now: Date) {
  if (!ok || unsure) return { stage: 0, due: koreaDate(now, GAPS[0]) };
  if (before.stage === null || before.due === null) return { stage: null, due: null };
  if (before.due > koreaDate(now)) return { stage: before.stage, due: before.due };
  const stage = before.stage + 1;
  return stage < GAPS.length ? { stage, due: koreaDate(now, GAPS[stage]) } : { stage: null, due: null };
}

/**
 * 선택지 순서를 섞는다 (원래 번호를 나열).
 * 정답이 지난번과 다른 자리에 오게 해서 번호만 외워 맞히지 못하게 한다. last: 지난번 정답 자리, 처음이면 책의 자리.
 */
export function shuffle(size: number, answer: number, last: number, random: () => number = Math.random): number[] {
  const order = Array.from({ length: size }, (_, i) => i);
  if (size < 2) return order;
  for (;;) {
    for (let i = size - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    if (order.indexOf(answer) !== last) return order;
  }
}
