import { readdirSync, readFileSync } from "node:fs";
import type { D1Database, D1PreparedStatement } from "@cloudflare/workers-types";
import { getPlatformProxy } from "wrangler";
import { connect } from "@/worker/db/client";
import type { Env } from "@/worker/env";

/** migrations/ 를 순서대로 적용 */
export async function migrate(d1: D1Database) {
  for (const file of readdirSync("migrations").filter((f) => f.endsWith(".sql")).sort()) {
    const statements = readFileSync(`migrations/${file}`, "utf8").split("--> statement-breakpoint");
    await d1.batch(statements.map((s) => d1.prepare(s)));
  }
}

/**
 * Node에서 쓰는 로컬 D1(getPlatformProxy)의 문장 객체를 요청이 끝날 때까지 붙들어 둔다.
 *
 * 이 D1은 실제 객체가 workerd에 있고 Node에는 번호만 있다. 문장을 batch에 넘긴 뒤 Node 쪽 객체가 가비지 컬렉션되면
 * miniflare가 "그 번호는 지워도 된다"를 보내는데, 요청이 밀려 있으면 이것이 먼저 닿아 batch가
 * "AssertionError: false == true"로 실패한다 (한꺼번에 몰리는 시험이 바쁜 서버에서 가끔 실패하던 까닭).
 * 실제 Worker 안에서는 번호로 넘기지 않으므로 생기지 않는다.
 */
export function holdStatements(d1: D1Database): D1Database {
  const inFlight = new Set<object>();
  const originals = new WeakMap<object, D1PreparedStatement>();
  const held = async <T>(statements: D1PreparedStatement[], run: () => Promise<T>) => {
    inFlight.add(statements);
    try {
      return await run();
    } finally {
      inFlight.delete(statements);
    }
  };
  const wrap = (s: D1PreparedStatement): D1PreparedStatement => {
    const call = (name: "first" | "run" | "all" | "raw") => (...args: unknown[]) => held([s], () => (s[name] as (...a: unknown[]) => Promise<unknown>)(...args));
    const wrapped = { bind: (...values: unknown[]) => wrap(s.bind(...values)), first: call("first"), run: call("run"), all: call("all"), raw: call("raw") } as D1PreparedStatement;
    originals.set(wrapped, s);
    return wrapped;
  };
  return {
    prepare: (query: string) => wrap(d1.prepare(query)),
    batch: (statements: D1PreparedStatement[]) => {
      const list = statements.map((s) => originals.get(s)!);
      return held(list, () => d1.batch(list));
    },
  } as D1Database;
}

/** 시험 파일마다 빈 D1 (메모리) */
export async function testDb() {
  const { env, dispose } = await getPlatformProxy<Env>({ remoteBindings: false, persist: false });
  const d1 = holdStatements(env.DB);
  await migrate(d1);
  return { db: connect(d1), d1, close: dispose };
}
