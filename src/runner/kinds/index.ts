import { newbKakao } from "./newb-kakao";
import { newbMemo } from "./newb-memo";
import { newbPolish } from "./newb-polish";
import { newbSource } from "./newb-wiki";
import { newbWorklog } from "./newb-worklog";
import type { AnyRunnerKind } from "./types";

/** 작업 종류 → 실행기 쪽 처리. Worker 쪽은 src/worker/jobs/kinds.ts */
export const KINDS: Record<string, AnyRunnerKind> = {
  "newb.memo": newbMemo,
  "newb.kakao": newbKakao,
  "newb.source": newbSource,
  "newb.polish": newbPolish,
  "newb.worklog": newbWorklog,
};
