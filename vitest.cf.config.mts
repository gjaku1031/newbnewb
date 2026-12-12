import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Cloudflare 쪽 시험 — 로컬 workerd의 D1에서 돈다 (Docker 필요 없음) */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./scripts/server-only-stub.mjs", import.meta.url)),
    },
  },
  test: { include: [process.env.MEASURE ? `test-cf/${process.env.MEASURE}.measure.ts` : "test-cf/**/*.test.ts"], testTimeout: 60_000, hookTimeout: 60_000 },
});
