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
  test: { include: [process.env.MEASURE ? `test-cf/${process.env.MEASURE}.measure.ts` : "test-cf/**/*.test.ts"], /* 같은 서버에서 다른 일이 함께 돌면 한 시험이 1분을 넘기도 한다 */ testTimeout: 180_000, hookTimeout: 180_000 },
});
