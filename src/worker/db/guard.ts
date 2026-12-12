import { sql, type SQL } from "drizzle-orm";
import { statement, type Db } from "./client";

/**
 * batch 맨 앞에 두는 조건 — 거짓이면 일부러 오류를 내 batch 전체를 되돌린다.
 * 읽은 뒤 쓰기 전에 값이 바뀌지 않았는지 확인하는 용도 (예전의 SELECT … FOR UPDATE 자리).
 *
 *   await db.batch([guard(db, sql`exists(select 1 from … where 아직 그대로)`), 쓰기1, 쓰기2])
 *
 * 되돌아갔는지는 isGuardFailure(error)로 구분한다.
 */
export const guard = (db: Db, condition: SQL) =>
  statement(db, sql`select case when ${condition} then 1 else json('newb-guard') end`);

export const isGuardFailure = (error: unknown): boolean => {
  for (let e = error; e instanceof Error; e = e.cause) if (/malformed JSON/i.test(e.message)) return true;
  return false;
};

/** 읽기 → guard가 있는 batch를, 그 사이 값이 바뀌었으면 처음부터 다시 한다 */
export async function retryOnGuard<T>(attempt: () => Promise<T>, times = 5): Promise<T> {
  for (let left = times; ; left--) {
    try {
      return await attempt();
    } catch (error) {
      if (!isGuardFailure(error) || left <= 1) throw error;
    }
  }
}
