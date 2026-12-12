import { addDays, format, parseISO } from "date-fns";
import { seoulToday } from "./today";

/** 위키 복습 간격 — 망각 곡선 계산은 내부에서만 (지금은 단순히 2배, 최대 60일) */
export function nextInterval(days: number) {
  return Math.min(60, Math.max(1, days * 2));
}

/** 오늘 다시 봤을 때의 다음 간격과 날짜 */
export function nextReviewIn(days: number) {
  const intervalDays = nextInterval(days);
  return { intervalDays, nextReview: format(addDays(parseISO(seoulToday()), intervalDays), "yyyy-MM-dd") };
}
