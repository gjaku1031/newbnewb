import { defineConfig, devices } from "@playwright/test";

/** 새 구조의 브라우저 시험: npm run cf:build && npm run test:cf:e2e — 정적 화면 + 로컬 workerd + D1 (Docker 필요 없음) */
export default defineConfig({
  testDir: "test-cf",
  testMatch: "**/*.spec.ts",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  outputDir: "test-results/cf",
  use: { ...devices["Desktop Chrome"], locale: "ko-KR", timezoneId: "Asia/Seoul", trace: "retain-on-failure" },
});
