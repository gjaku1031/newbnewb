"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { ApiError, get } from "@/lib/api";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import { SignedOut } from "@/components/auth/SignedOut";
import { PageSkeleton } from "@/components/PageSkeleton";
import { AppShell } from "@/components/shell/AppShell";
import { QuickMemo } from "@/components/memo/QuickMemo";
import { ItemPeek } from "@/components/item/ItemPeek";
import { Button } from "@/components/ui";
import { WorkspaceProvider } from "./WorkspaceProvider";

type State = { at: "loading" } | { at: "signedOut" } | { at: "failed" } | { at: "ready"; snapshot: WorkspaceSnapshot };

/**
 * 로그인 확인 → 작업공간을 API로 받아 화면 전체에 공급.
 * 정적 파일에는 뼈대만 들어 있고 개인 데이터는 로그인한 브라우저만 받는다 (로그인 전이면 API가 401).
 */
export function WorkspaceGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>({ at: "loading" });
  const load = useCallback(
    () =>
      get<WorkspaceSnapshot>("workspace").then(
        (snapshot) => setState({ at: "ready", snapshot }),
        (error: unknown) => {
          if (error instanceof ApiError && error.status === 401) return setState({ at: "signedOut" });
          console.error("[workspace] 불러오기 실패", error);
          setState({ at: "failed" });
        },
      ),
    [],
  );
  useEffect(() => void load(), [load]);

  if (state.at === "loading") return <PageSkeleton />;
  if (state.at === "signedOut") return <SignedOut onSignedIn={load} />;
  if (state.at === "failed") {
    return (
      <main className="grid min-h-dvh place-items-center px-6 text-center">
        <div>
          <p role="alert" className="text-[14px] text-danger">
            작업공간을 불러오지 못했어요.
          </p>
          <Button className="mt-4" onClick={load}>
            다시 불러오기
          </Button>
        </div>
      </main>
    );
  }
  return (
    <WorkspaceProvider initial={state.snapshot}>
      <AppShell>{children}</AppShell>
      {/* ?item=… 이면 어느 화면에서든 항목 사이드 패널 */}
      <Suspense fallback={null}>
        <ItemPeek />
      </Suspense>
      <QuickMemo />
    </WorkspaceProvider>
  );
}
