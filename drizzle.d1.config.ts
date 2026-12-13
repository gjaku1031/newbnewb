import { defineConfig } from "drizzle-kit";

/** D1 마이그레이션 SQL 만들기: npm run cf:generate → npm run cf:migrate (로컬 D1에 적용) */
export default defineConfig({
  dialect: "sqlite",
  schema: ["./src/worker/db/schema.ts", "./src/worker/jobs/schema.ts", "./src/worker/study/schema.ts", "./src/worker/books/schema.ts"],
  out: "./migrations",
});
