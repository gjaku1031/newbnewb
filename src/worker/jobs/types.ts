import type { BatchItem } from "drizzle-orm/batch";
import type { JobError } from "@/lib/jobs";
import type { Db } from "../db/client";

export type Statement = BatchItem<"sqlite">;

export interface Job {
  id: string;
  kind: string;
  ref: string;
  /** 부탁할 때 넣은 값 (JSON 글자) */
  input: string;
}

/**
 * 작업 종류 하나의 Worker 쪽. 더하는 법은 docs/JOBS.md
 * 실행기가 JSON 검사를 끝내고 보내므로 여기서는 쓰기에 필요한 최소 모양만 본다 (요청당 CPU 10ms).
 */
export interface WorkerKind {
  /** 결과 글자 수 한도 (기본 200,000) */
  maxResult?: number;
  /** 진행 중에 같은 것을 또 부탁해도 다시 돌지 않는다 — 두 번 돌면 결과가 겹쳐 생기는 종류 */
  once?: boolean;
  /** 실행기가 가져갈 때 최신 자료로 만든 input (JSON 글자). null이면 할 일이 없어진 것이라 작업을 지운다. 없으면 부탁할 때 넣은 input 그대로 */
  load?: (db: Db, job: Job) => Promise<string | null>;
  /**
   * 결과를 저장할 문장들. 실행하지 않고 돌려주면 "아직 내 점유인지" 확인과 한 batch로 묶인다 → 한 번만 남는다.
   * 모양이 틀리면 BadResult를 던진다. 문장에 guard()를 넣으면, 막혔을 때 처음부터 다시 부른다.
   */
  apply: (db: Db, job: Job, result: unknown) => Statement[] | Promise<Statement[]>;
  /** 끝내 실패했을 때 함께 쓸 문장들 */
  fail?: (db: Db, job: Job, error: JobError) => Statement[];
}

/** 실행기가 보낸 결과를 저장할 수 없음 */
export class BadResult extends Error {}
