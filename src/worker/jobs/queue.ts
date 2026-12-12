import { and, eq, sql, type SQL } from "drizzle-orm";
import { MAX_ATTEMPTS, type ClaimRequest, type JobError, type JobReport, type JobView, type RunnerView } from "@/lib/jobs";
import { newId } from "@/server/ids";
import { statement, type Db } from "../db/client";
import { guard, isGuardFailure, retryOnGuard } from "../db/guard";
import { inSeconds, inSecondsSql, NOW, NOW_SQL } from "../db/time";
import { HttpError } from "../http";
import { KINDS } from "./kinds";
import { jobs } from "./schema";
import { BadResult, type Job, type Statement, type WorkerKind } from "./types";

const kindOf = (name: string): WorkerKind | undefined => (Object.hasOwn(KINDS, name) ? KINDS[name]() : undefined);
const batch = (db: Db, [first, ...rest]: Statement[]) => db.batch([first, ...rest]);

/* ───────── 부탁하는 쪽 (newb·공부 모듈의 API) ───────── */

export interface NewJob {
  kind: string;
  /** 같은 kind+ref는 동시에 돌지 않고, 대기 중이면 하나로 모인다 */
  ref: string;
  input?: unknown;
  /** 0 사람이 화면에서 기다림(기본), 1 예약·일괄 */
  priority?: 0 | 1;
}

/**
 * 작업을 부탁하는 문장. await하면 바로 실행되고, 다른 쓰기와 한 batch에 넣어도 된다.
 * - 이미 대기 중이면 새 input으로 바뀐다 (여러 번 부탁해도 한 번)
 * - 진행 중이면 그것이 끝난 뒤 새 input으로 한 번 더 돈다 (once인 종류는 무시)
 * 누가 부탁할 수 있는지는 부르는 쪽이 이미 확인했어야 한다.
 */
export function enqueue(db: Db, { kind, ref, input = null, priority = 0 }: NewJob) {
  const known = kindOf(kind);
  if (!known) throw new Error(`등록하지 않은 작업 종류: ${kind}`);
  const again = known.once
    ? sql`nothing`
    : sql`update set
        next_input = case status when 'running' then excluded.input end,
        input = case status when 'running' then input else excluded.input end,
        attempts = case status when 'running' then attempts else 0 end,
        run_after = case status when 'running' then run_after else excluded.run_after end,
        priority = min(priority, excluded.priority)`;
  return statement(
    db,
    sql`insert into ${jobs} (id, kind, ref, input, priority) values (${newId("j")}, ${kind}, ${ref}, ${JSON.stringify(input)}, ${priority})
      on conflict (kind, ref) where status in ('queued', 'running') do ${again}`,
  );
}

/** 작업을 없애는 문장 (대상이 지워졌을 때). 진행 중이면 결과는 버려진다 */
export const cancelJob = (db: Db, kind: string, ref: string) => db.delete(jobs).where(and(eq(jobs.kind, kind), eq(jobs.ref, ref)));

/** 실행기는 길어도 1분마다 소식을 보낸다. 이만큼 없으면 꺼진 것으로 본다 */
const OFF_AFTER_SECONDS = 180;
/** RunnerView 모양의 JSON 한 줄 (소식이 온 적 없으면 줄이 없다) */
export const RUNNER_QUERY = `select json_object('state', iif(seen_at < ${inSecondsSql(-OFF_AFTER_SECONDS)}, 'off', state), 'loginExpiresAt', login_expires_at) as j from job_runner where id = 1`;
export const NO_RUNNER: RunnerView = { state: "off", loginExpiresAt: null };

/** 화면에 보일 작업 상태 (가장 나중에 부탁한 것). 부탁한 적이 없으면 null */
export async function jobStatus(db: Db, kind: string, ref: string): Promise<JobView | null> {
  const [job, runner] = await db.$client.batch<{ status: JobView["status"]; error: JobError | null; j: string }>([
    db.$client.prepare("select status, error from jobs where kind = ? and ref = ? order by created_at desc, rowid desc limit 1").bind(kind, ref),
    db.$client.prepare(RUNNER_QUERY),
  ]);
  const found = job.results[0];
  if (!found) return null;
  return { status: found.status, error: found.error, runner: runner.results[0] ? JSON.parse(runner.results[0].j) : NO_RUNNER };
}

/* ───────── 실행기 쪽 ───────── */

const LIVE = "status in ('queued', 'running')";

/** 5초마다 불리므로 직접 쓴 SQL로 한 번에. 상태는 1분에 한 번이나 달라졌을 때만 쓴다 (하루 쓰기 한도) */
const SEEN = `insert into job_runner (id, seen_at, state, login_expires_at) values (1, ${NOW_SQL}, ?1, ?2)
  on conflict (id) do update set seen_at = excluded.seen_at, state = excluded.state, login_expires_at = excluded.login_expires_at
  where seen_at < ${inSecondsSql(-55)} or state <> excluded.state or login_expires_at is not excluded.login_expires_at`;
/** 실행기가 죽어 점유가 끝났는데 더 해 볼 횟수가 없는 것 */
const EXHAUSTED = `select id, kind, ref, input, claim, attempts, next_input as nextInput from jobs
  where ${LIVE} and status = 'running' and lease_until <= ${NOW_SQL} and attempts >= ${MAX_ATTEMPTS} limit 5`;
/** 고르기와 점유가 한 문장이라 동시에 물어도 한쪽만 받는다 */
const CLAIM = `update jobs set status = 'running', attempts = attempts + 1, claim = ?1,
    lease_until = strftime('%Y-%m-%d %H:%M:%f', 'now', (select value from json_each(?2) where key = jobs.kind) || ' seconds')
  where id = (select id from jobs where ${LIVE} and attempts < ${MAX_ATTEMPTS} and kind in (select key from json_each(?2))
    and ((status = 'queued' and run_after <= ${NOW_SQL}) or (status = 'running' and lease_until <= ${NOW_SQL}))
    order by priority, created_at, rowid limit 1)
  returning id, kind, ref, input`;

type Held = Job & { claim: string; attempts: number; nextInput: string | null };

/** 할 일 하나를 점유한다. ClaimedJob 모양의 JSON 글자, 없으면 null */
export async function claimJob(db: Db, req: ClaimRequest): Promise<string | null> {
  const d1 = db.$client;
  const claim = crypto.randomUUID();
  const [, exhausted, claimed] = await d1.batch<unknown>([
    d1.prepare(SEEN).bind(req.state, req.loginExpiresAt),
    d1.prepare(EXHAUSTED),
    d1.prepare(CLAIM).bind(claim, JSON.stringify(req.kinds)),
  ]);
  for (const job of exhausted.results as Held[]) await close(db, job, "crash");

  const job = claimed.results[0] as Job | undefined;
  if (!job) return null;
  const load = kindOf(job.kind)?.load;
  const input = load ? await load(db, job) : job.input;
  if (input === null) {
    await db.delete(jobs).where(and(eq(jobs.id, job.id), eq(jobs.claim, claim)));
    return null;
  }
  return `{"id":${JSON.stringify(job.id)},"kind":${JSON.stringify(job.kind)},"claim":"${claim}","input":${input}}`;
}

const mine = (job: Held) => sql`exists(select 1 from ${jobs} where id = ${job.id} and status = 'running' and claim = ${job.claim})`;

/** 이번 차례를 끝내는 문장. 그 사이 다시 부탁받았으면 끝내지 않고 새 input으로 대기에 넣는다 (next_input은 쓰는 순간의 값을 본다) */
const finish = (db: Db, id: string, status: "done" | "failed", error: JobError | null) =>
  statement(
    db,
    sql`update ${jobs} set
      status = iif(next_input is null, ${status}, 'queued'), error = iif(next_input is null, ${error}, null),
      input = coalesce(next_input, 'null'), next_input = null, lease_until = null,
      attempts = iif(next_input is null, attempts, 0), run_after = ${NOW}, finished_at = iif(next_input is null, ${NOW}, null)
      where id = ${id}`,
  );

/** 되돌려 놓거나(다시 할 수 있을 때) 실패로 닫는다 */
async function close(db: Db, job: Held, error: JobError, final = true) {
  // 다시 부탁받은 것이 있으면 실패로 알리지 않고 그것부터 한다
  const again = job.nextInput !== null;
  try {
    if (final || again) {
      await batch(db, [
        guard(db, sql`${mine(job)} and (select next_input is not null from ${jobs} where id = ${job.id}) = ${again ? 1 : 0}`),
        ...(again ? [] : (kindOf(job.kind)?.fail?.(db, job, error) ?? [])),
        finish(db, job.id, "failed", error),
      ]);
    } else await requeue(db, job, inSeconds(job.attempts < 2 ? 30 : 120));
  } catch (e) {
    if (!isGuardFailure(e)) throw e;
    return false;
  }
  return true;
}

const requeue = (db: Db, job: Held, runAfter: SQL, attempts = job.attempts) =>
  statement(
    db,
    sql`update ${jobs} set status = 'queued', lease_until = null, input = coalesce(next_input, input),
      attempts = iif(next_input is null, ${attempts}, 0), run_after = iif(next_input is null, ${runAfter}, ${NOW}), next_input = null
      where id = ${job.id} and status = 'running' and claim = ${job.claim}`,
  );

const LOST = "이미 다른 곳에서 가져갔거나 없어진 작업이에요";
const DEFAULT_MAX_RESULT = 200_000;

/**
 * 실행기가 보낸 결과·실패·되돌려 놓기를 저장한다.
 * 같은 것을 다시 보내면(응답을 못 받은 경우) 또 쓰지 않고 성공으로 답한다. 점유를 잃었으면 409.
 */
export async function reportJob(db: Db, id: string, body: JobReport, size: number): Promise<void> {
  await retryOnGuard(async () => {
    const job = await db.$client
      .prepare("select id, kind, ref, input, status, claim, attempts, next_input as nextInput from jobs where id = ?")
      .bind(id)
      .first<Held & { status: JobView["status"] }>();
    if (!job || job.claim !== body.claim) throw new HttpError(409, LOST);
    if (job.status !== "running") return;

    if ("release" in body) return void (await requeue(db, job, NOW, Math.max(0, job.attempts - 1)));
    if ("error" in body) {
      const final = body.error === "refused" || job.attempts >= MAX_ATTEMPTS;
      // 그 사이 다시 부탁받았으면 처음부터 다시 본다
      if (!(await close(db, job, body.error, final))) return reportJob(db, id, body, size);
      return;
    }
    const kind = kindOf(job.kind);
    if (!kind) throw new HttpError(400, "모르는 작업 종류예요");
    if (size > (kind.maxResult ?? DEFAULT_MAX_RESULT)) throw new HttpError(413, "결과가 너무 커요");
    let writes: Statement[];
    try {
      writes = await kind.apply(db, job, body.result);
    } catch (e) {
      throw e instanceof BadResult ? new HttpError(400, e.message) : e;
    }
    await batch(db, [
      guard(db, mine(job)),
      ...writes,
      finish(db, job.id, "done", null),
      db.delete(jobs).where(sql`finished_at < ${inSeconds(-30 * 86_400)}`),
    ]);
  });
}
