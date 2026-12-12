"use client";

import dynamic from "next/dynamic";

/** 개발할 때만 쓰는 도구. 배포용 빌드에서는 조건이 거짓으로 굳어 import째 빠진다 */
const AgentationToolbar =
  process.env.NODE_ENV === "development"
    ? dynamic(() => import("./AgentationToolbar").then((m) => m.AgentationToolbar), { ssr: false })
    : null;

export const DevTools = () => AgentationToolbar && <AgentationToolbar />;
