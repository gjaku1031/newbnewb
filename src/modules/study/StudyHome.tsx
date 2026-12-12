"use client";

import { useState } from "react";
import { logout } from "@/components/auth/passkeyClient";
import { Button } from "@/components/ui";

/** 공부 모듈이 채울 자리. 지금은 로그인이 되는지 확인하는 빈 화면이다 */
export function StudyHome() {
  const [error, setError] = useState<string | null>(null);
  return (
    <main className="grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <h1 className="text-[20px] font-bold tracking-[-0.02em]">공부</h1>
        <p className="mt-3 text-[15px] text-muted">아직 준비 중이에요.</p>
        <Button
          variant="ghost"
          className="mt-6"
          onClick={async () => {
            const failed = await logout();
            if (failed) setError(failed);
            else window.location.reload();
          }}
        >
          로그아웃
        </Button>
        {error && (
          <p role="alert" className="mt-3 text-[13px] text-danger">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
