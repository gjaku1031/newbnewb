/**
 * Claude 작업 — Worker와 실행기(src/runner)가 주고받는 모양. 설명은 docs/JOBS.md
 */

/** 작업이 실패한 까닭. timeout 시간 초과 · format 결과 형식이 틀림 · refused Claude가 거절 · crash 그 밖 */
export const JOB_ERRORS = ["timeout", "format", "refused", "crash"] as const;
export type JobError = (typeof JOB_ERRORS)[number];

/** 처음 한 번 + 다시 두 번 */
export const MAX_ATTEMPTS = 3;

/** 실행기가 스스로 알리는 상태. login 로그인이 풀림 · limit 사용 한도 — 둘 다 작업은 실패하지 않고 기다린다 */
export const RUNNER_STATES = ["ok", "login", "limit"] as const;
export type RunnerState = (typeof RUNNER_STATES)[number];

/** POST /api/runner/claim */
export interface ClaimRequest {
  /** 지금 할 수 있는 종류 → 점유할 초. 비우면 상태만 알린다 */
  kinds: Record<string, number>;
  state: RunnerState;
  /** 이 서버 Claude 로그인이 끝나는 때 (ISO) */
  loginExpiresAt: string | null;
}
export interface ClaimedJob {
  id: string;
  kind: string;
  /** 이번 점유의 표 — 결과를 보낼 때 함께 보낸다 */
  claim: string;
  input: unknown;
}

/** POST /api/runner/jobs/:id */
export type JobReport = { claim: string } & ({ result: unknown } | { error: JobError } | { release: true });

/** 화면에 보이는 실행기 상태. off: 한동안 소식이 없음 (꺼졌거나 서버에 닿지 못함) */
export interface RunnerView {
  state: RunnerState | "off";
  loginExpiresAt: string | null;
}

/** 로그인이 곧(3일 안) 끝나거나 이미 끝났는지 */
export const loginEndsSoon = (r: RunnerView, now = Date.now()) => !!r.loginExpiresAt && Date.parse(r.loginExpiresAt) - now < 3 * 86_400_000;

/** 화면이 보는 작업 하나의 상태 */
export interface JobView {
  status: "queued" | "running" | "done" | "failed";
  error: JobError | null;
  runner: RunnerView;
}
