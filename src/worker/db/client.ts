import type { D1Database } from "@cloudflare/workers-types";
import type { SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

/**
 * D1 연결.
 *
 * D1에는 대화형 트랜잭션(읽고 → 계산하고 → 쓰기를 한 묶음으로)과 행 잠금이 없다. 대신
 * - batch([...])는 통째로 성공하거나 통째로 되돌아간다
 * - "한 번만"은 조건을 쓰기 문장 안에 넣어 지킨다 (DELETE … RETURNING, UPDATE … WHERE 아직 안 쓴 것)
 * - 읽은 값을 바탕으로 여러 줄을 쓸 때는 batch 맨 앞에 guard()를 둔다
 */
const create = (d1: D1Database) => drizzle(d1);
export type Db = ReturnType<typeof create>;
const connections = new WeakMap<D1Database, Db>();

export const connect = (d1: D1Database) => {
  // 스키마를 넘기지 않는다 — 안 쓰는 db.query용 관계 계산이 요청마다 CPU를 쓴다. 연결 객체도 한 번만 만든다
  const made = connections.get(d1) ?? create(d1);
  connections.set(d1, made);
  return made;
};

/**
 * batch에 넣을 수 있는 직접 쓴 SQL 문장.
 * drizzle 0.45의 db.run(sql`…`)은 값이 있으면 batch 안에서 실패한다 (준비된 문장이 없어 bind를 못 함) → 붙여서 돌려준다.
 */
export function statement(db: Db, query: SQL) {
  const raw = db.run(query);
  return Object.assign(raw, { stmt: db.$client.prepare(raw.getQuery().sql) });
}
