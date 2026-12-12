import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const devRewrites = async () => [
  // 화면 주석 도구(Agentation)는 개발할 때만 쓴다: 브라우저 → 같은 주소 → 주석 서버
  { source: "/api/agentation/:path*", destination: `${process.env.AGENTATION_URL ?? "http://localhost:4747"}/:path*` },
  { source: "/api/:path*", destination: `${process.env.WORKER_URL ?? "http://localhost:8787"}/api/:path*` },
  { source: "/wiki/:slug", destination: "/wiki/_" },
  { source: "/questions/:id", destination: "/questions/_" },
];

/** 화면은 정적 파일로만 만든다 (out/ → Cloudflare 정적 자산). 데이터는 src/worker의 API가 맡는다 */
const config = (phase: string): NextConfig => ({
  // 개발 서버에서는 Worker가 하던 일(/api, 상세 화면 껍데기)을 rewrites로 대신한다 (정적 내보내기는 rewrites를 쓸 수 없음)
  ...(phase === PHASE_DEVELOPMENT_SERVER ? { rewrites: devRewrites } : { output: "export" as const }),
  // 화면 파일은 모두 .tsx. 예전 서버 코드(route.ts 등)는 2단계에서 옮길 때까지 남겨 두되 빌드에 넣지 않는다
  pageExtensions: ["tsx"],
  // 오른쪽 아래는 Agentation 주석 툴바 자리라 Next 개발 배지는 끔 (에러 오버레이는 그대로 뜸)
  devIndicators: false,
  // 다른 기기(Tailscale 등)에서 개발 서버에 접속할 때 허용할 주소 — 쉼표로 구분 (예: DEV_ORIGINS=100.x.x.x,my-host)
  allowedDevOrigins: (process.env.DEV_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
});

export default config;
