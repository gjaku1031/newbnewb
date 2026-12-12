import { readdirSync, readFileSync } from "node:fs";
import type { D1Database } from "@cloudflare/workers-types";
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

/** 시험 파일마다 빈 D1 (메모리) */
export async function testDb() {
  const { env, dispose } = await getPlatformProxy<Env>({ persist: false });
  await migrate(env.DB);
  return { db: connect(env.DB), d1: env.DB, close: dispose };
}
