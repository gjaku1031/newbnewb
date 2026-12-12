import { newbMemo } from "./newb-memo";
import type { AnyRunnerKind } from "./types";

/** 작업 종류 → 실행기 쪽 처리. Worker 쪽은 src/worker/jobs/kinds.ts */
export const KINDS: Record<string, AnyRunnerKind> = {
  "newb.memo": newbMemo,
};
