"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ApiError, get } from "@/lib/api";
import { useRecordTrail } from "@/lib/trail";
import type { Role } from "@/lib/role";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import { isStudyPath, RoleContext } from "@/components/ModeToggle";
import { Chat } from "@/components/chat/Chat";
import { SignedOut } from "@/components/auth/SignedOut";
import { PageSkeleton } from "@/components/PageSkeleton";
import { AppShell } from "@/components/shell/AppShell";
import { QuickMemo } from "@/components/memo/QuickMemo";
import { ItemPeek } from "@/components/item/ItemPeek";
import { Toaster } from "@/components/Toast";
import { Button } from "@/components/ui";
import { WorkspaceProvider } from "./WorkspaceProvider";

type Loaded<T> = { at: "loading" } | { at: "signedOut" } | { at: "failed" } | { at: "ready"; value: T };

/** API 하나를 받아 온다. 로그인 전(401)과 실패를 나눠 알려 준다 */
function useLoad<T>(path: string) {
  const [state, setState] = useState<Loaded<T>>({ at: "loading" });
  const load = useCallback(
    () =>
      get<T>(path).then(
        (value) => setState({ at: "ready", value }),
        (error: unknown) => {
          if (error instanceof ApiError && error.status === 401) return setState({ at: "signedOut" });
          console.error(`[${path}] 불러오기 실패`, error);
          setState({ at: "failed" });
        },
      ),
    [path],
  );
  useEffect(() => void load(), [load]);
  return [state, load] as const;
}

/**
 * 누구인지 확인하고 알맞은 화면을 연다. 진짜 문은 서버(src/worker/routes.ts)가 지키고, 여기서는 화면만 고른다.
 * - 공부 화면(/study)은 newb의 메뉴·작업공간 없이 그대로
 * - 공부만 하는 사람(study)이 다른 주소를 열면 /study로 — newb 화면을 그리지도, 작업공간을 부르지도 않는다
 * - 나머지는 주인(owner)의 작업공간
 */
export function WorkspaceGate({ children }: { children: React.ReactNode }) {
  const [me, load] = useLoad<{ user: { role: Role } }>("auth/me");
  const pathname = usePathname();
  const router = useRouter();
  useRecordTrail(`${pathname}?${useSearchParams()}`);
  const lost = me.at === "ready" && me.value.user.role !== "owner" && !isStudyPath(pathname);
  useEffect(() => {
    if (lost) router.replace("/study");
  }, [lost, router]);

  if (me.at === "loading" || lost) return <PageSkeleton />;
  if (me.at === "signedOut") return <SignedOut onSignedIn={load} />;
  if (me.at === "failed") return <LoadFailed onRetry={load} />;
  return (
    <RoleContext value={me.value.user.role}>
      {/* 일과 공부를 오가도 대화와 받던 답이 이어지게 바깥에 하나만 둔다 */}
      <Chat who={me.value.user.role} beside={!isStudyPath(pathname)}>
        {isStudyPath(pathname) ? children : <Workspace onSignedOut={load}>{children}</Workspace>}
      </Chat>
    </RoleContext>
  );
}

/**
 * 작업공간을 API로 받아 화면 전체에 공급.
 * 정적 파일에는 뼈대만 들어 있고 개인 데이터는 로그인한 브라우저만 받는다 (로그인 전이면 API가 401).
 */
function Workspace({ onSignedOut, children }: { onSignedOut: () => void; children: React.ReactNode }) {
  const [state, load] = useLoad<WorkspaceSnapshot>("workspace");
  useEffect(() => {
    if (state.at === "signedOut") onSignedOut();
  }, [state.at, onSignedOut]);

  if (state.at === "loading" || state.at === "signedOut") return <PageSkeleton />;
  if (state.at === "failed") return <LoadFailed onRetry={load} />;
  return (
    <WorkspaceProvider initial={state.value}>
      <AppShell>{children}</AppShell>
      {/* ?item=… 이면 어느 화면에서든 항목 사이드 패널 */}
      <Suspense fallback={null}>
        <ItemPeek />
      </Suspense>
      <QuickMemo />
      <Toaster />
    </WorkspaceProvider>
  );
}

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <p role="alert" className="text-danger">
          작업공간을 불러오지 못했어요.
        </p>
        <Button className="mt-4" onClick={onRetry}>
          다시 불러오기
        </Button>
      </div>
    </main>
  );
}
