import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-e2e/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // 번들 결과물
    "dist/**",
    // wrangler dev가 띄울 때 만드는 묶음
    ".wrangler/**",
    // e2e 결과물 (Playwright 리포트·트레이스)
    "test-results/**",
    "playwright-report/**",
    // 이 컴퓨터에만 두는 것 (git에도 없음)
    ".private/**",
  ]),
]);

export default eslintConfig;
