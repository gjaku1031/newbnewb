import type { ClaimedJob, JobReport, RunnerState } from "@/lib/jobs";
import { ApiError, type Api } from "./api";
import type { askClaude, limitLifted, loginStatus } from "./claude";
import type { AnyRunnerKind } from "./kinds/types";

/** 묻는 간격: 5초 → 하루 17,280번 (무료 한도 10만의 17%) */
const ASK_MS = 5_000;
/** 일하는 중이거나 로그인·한도로 쉬는 동안 "살아 있음"을 알리는 간격 (서버는 3분 동안 소식이 없으면 꺼졌다고 본다) */
const BEAT_MS = 60_000;
const LOGIN_CHECK_MS = 5 * 60_000;
const LOGIN_REFRESH_MS = 60 * 60_000;
const LIMIT_CHECK_MS = 30 * 60_000;
/** 점유는 Claude에게 주는 시간보다 이만큼 길게 (정리하고 보내는 시간) */
const LEASE_EXTRA = 60;

export interface RunnerDeps {
  api: Api;
  kinds: Record<string, AnyRunnerKind>;
  ask: typeof askClaude;
  login: typeof loginStatus;
  limitLifted: typeof limitLifted;
  log: (line: string) => void;
  /** 멈추라는 신호 — 하던 작업은 되돌려 놓고 끝낸다 */
  signal: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export function createRunner({ api, kinds, ask, login, limitLifted, log, signal, now = Date.now, ...deps }: RunnerDeps) {
  const sleep =
    deps.sleep ??
    ((ms: number) =>
      new Promise<void>((done) => {
        const end = () => (clearTimeout(timer), signal.removeEventListener("abort", end), done());
        const timer = setTimeout(end, ms);
        signal.addEventListener("abort", end);
        if (signal.aborted) end();
      }));
  const leases = Object.fromEntries(Object.entries(kinds).map(([name, k]) => [name, k.timeoutSec + LEASE_EXTRA]));

  let state: RunnerState = "ok";
  let loginExpiresAt: string | null = null;
  /** 다음에 로그인·한도를 볼 때 */
  let checkAt = 0;

  const become = (next: RunnerState) => {
    if (next !== state) log(`상태: ${state} → ${next}`);
    state = next;
    checkAt = now() + { ok: LOGIN_REFRESH_MS, login: LOGIN_CHECK_MS, limit: LIMIT_CHECK_MS }[next];
  };

  async function check() {
    if (now() < checkAt) return;
    const seen = await login();
    loginExpiresAt = seen.expiresAt;
    if (!seen.loggedIn) become("login");
    else if (state === "limit") become((await limitLifted(signal)) ? "ok" : "limit");
    else become("ok");
  }

  /** 닿을 때까지 몇 번 더 보낸다. 보냈거나 서버가 이 점유를 더 받지 않으면 null, 결과가 틀렸다고 하면 그 상태 */
  async function deliver(id: string, body: JobReport): Promise<number | null> {
    for (let i = 0; ; i++) {
      try {
        await api.report(id, body);
        return null;
      } catch (e) {
        const status = e instanceof ApiError ? e.status : -1;
        log(`${id} 보내기 실패 (${status})`);
        if (status === 409) return null;
        // 멈추는 중이면 오래 붙들지 않는다 — 못 보낸 작업은 점유가 끝나면 다시 나간다
        if (!(e instanceof ApiError && e.temporary) || i >= 5 || signal.aborted) return status;
        await sleep(Math.min(30_000, 2_000 * 2 ** i));
      }
    }
  }

  async function work(job: ClaimedJob) {
    const started = now();
    const beat = setInterval(() => void api.claim({ kinds: {}, state, loginExpiresAt }).catch(() => {}), BEAT_MS);
    try {
      const out = await ask(kinds[job.kind], job.input, signal);
      const took = `${Math.round((now() - started) / 1000)}초`;
      if (out.ok) {
        const refused = await deliver(job.id, { claim: job.claim, result: out.result });
        log(`${job.id} ${job.kind} ${refused === null ? "끝" : `저장 안 됨 (${refused})`} ${took}`);
        // 서버가 결과의 모양·크기를 거절했다 → 다시 만들게 한다. 서버 오류가 이어지는 것도 횟수를 센다
        if (refused !== null && refused !== 0 && refused !== 401) await deliver(job.id, { claim: job.claim, error: refused === 400 || refused === 413 ? "format" : "crash" });
        return;
      }
      log(`${job.id} ${job.kind} ${out.why} ${took} — ${out.detail}`);
      if (out.why === "login" || out.why === "limit" || out.why === "stopped") {
        if (out.why !== "stopped") become(out.why);
        await deliver(job.id, { claim: job.claim, release: true });
      } else await deliver(job.id, { claim: job.claim, error: out.why });
    } finally {
      clearInterval(beat);
    }
  }

  /** 한 바퀴. 다음 바퀴까지 쉴 ms를 돌려준다 */
  async function step(): Promise<number> {
    await check();
    const job = await api.claim({ kinds: state === "ok" ? leases : {}, state, loginExpiresAt });
    if (!job) return state === "ok" ? ASK_MS : BEAT_MS;
    await work(job);
    return 0;
  }

  async function run() {
    let failures = 0;
    while (!signal.aborted) {
      let wait: number;
      try {
        wait = await step();
        failures = 0;
      } catch (e) {
        failures++;
        const status = e instanceof ApiError ? e.status : -1;
        // 토큰이 틀린 것은 기다린다고 풀리지 않는다. 자주 물으면 요청만 쓴다
        wait = status === 401 ? 5 * 60_000 : Math.min(60_000, ASK_MS * 2 ** (failures - 1));
        if (failures === 1 || status === 401) log(status < 0 ? `오류: ${e instanceof Error ? e.message : e}` : `서버에 닿지 못함 (${status})`);
      }
      if (wait > 0) await sleep(wait);
    }
  }

  return { step, run };
}
