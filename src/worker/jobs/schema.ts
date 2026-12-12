import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { JobError, JobView, RunnerState } from "@/lib/jobs";
import { NOW } from "../db/time";

/*
 * Claude에게 맡길 작업. newb와 공부 모듈이 함께 쓰고 종류(kind)의 앞말로 나눈다 (newb.memo, study.note).
 * 같은 kind+ref는 살아 있는(대기·진행) 줄이 하나뿐이라 둘이 동시에 돌 수 없다.
 */
export const jobs = sqliteTable(
  "jobs",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    /** 무엇에 대한 작업인지 (메모 id 등) */
    ref: text("ref").notNull(),
    /** 실행기에 넘길 JSON. 끝나면 비운다 */
    input: text("input").notNull(),
    /** 0 사람이 기다림, 1 예약·일괄 */
    priority: integer("priority").notNull(),
    status: text("status").$type<JobView["status"]>().notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    runAfter: text("run_after").notNull().default(NOW),
    claim: text("claim"),
    leaseUntil: text("lease_until"),
    /** 진행 중에 다시 부탁받은 것 — 지금 것이 끝나면 이 input으로 한 번 더 돈다 */
    nextInput: text("next_input"),
    error: text("error").$type<JobError>(),
    createdAt: text("created_at").notNull().default(NOW),
    finishedAt: text("finished_at"),
  },
  (t) => [
    uniqueIndex("jobs_live").on(t.kind, t.ref).where(sql`status in ('queued', 'running')`),
    // 실행기가 5초마다 보는 색인 — 끝난 줄은 들어가지 않아 늘 작다
    index("jobs_waiting").on(t.priority, t.createdAt).where(sql`status in ('queued', 'running')`),
    index("jobs_ref").on(t.kind, t.ref),
  ],
);

/** 실행기가 마지막으로 알려 온 상태 (한 줄, id = 1) */
export const jobRunner = sqliteTable("job_runner", {
  id: integer("id").primaryKey(),
  seenAt: text("seen_at").notNull(),
  state: text("state").$type<RunnerState>().notNull(),
  loginExpiresAt: text("login_expires_at"),
});
