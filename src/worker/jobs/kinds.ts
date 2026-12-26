import { polishJob, worklogJob } from "../services/drafts";
import { kakaoJob } from "../services/kakaoRead";
import { memoJob } from "../services/memos";
import { organizeJob } from "../services/wikiJobs";
import type { WorkerKind } from "./types";

/**
 * 작업 종류 → Worker 쪽 처리. 실행기 쪽은 src/runner/kinds/index.ts
 * 함수로 감싸는 까닭: 처리 쪽도 enqueue를 쓰느라 서로 import하므로, 부를 때 꺼내야 불러오는 순서를 타지 않는다.
 */
export const KINDS: Record<string, () => WorkerKind> = {
  "newb.memo": () => memoJob,
  "newb.kakao": () => kakaoJob,
  "newb.source": () => organizeJob,
  "newb.polish": () => polishJob,
  "newb.worklog": () => worklogJob,
};
