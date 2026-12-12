"use client";

import { useEffect, useState } from "react";
import { Agentation } from "agentation";

/**
 * 화면에 주석을 달아 Claude Code에 바로 전달하는 Agentation 툴바. 개발 서버(next dev)에서만 뜬다 (DevTools.tsx).
 * - 주인(owner)에게만 보인다 (/api/auth/me 확인)
 * - 주석은 같은 주소의 /api/agentation으로 보내고, 개발 서버가 주석 서버(4747)로 넘긴다 (next.config.ts)
 *   → Windows·Mac·iPhone·iPad 어느 기기에서 접속해도 같은 방식으로 동작
 */
export function AgentationToolbar() {
  const [endpoint, setEndpoint] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { user?: { role: string } } | null) => {
        if (alive && body?.user?.role === "owner") setEndpoint(`${window.location.origin}/api/agentation`);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!endpoint) return null;
  return <Agentation endpoint={endpoint} appName="newb" />;
}
