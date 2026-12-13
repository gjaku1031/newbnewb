"use client";

import { useState, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui";
import { loginWithPasskey, registerPasskey } from "./passkeyClient";

const noop = () => () => {};

/** 로그인 화면. 주소에 ?invite=… 가 있으면 첫 Passkey 등록 화면. 로그인하면 onSignedIn으로 작업공간을 불러온다 */
export function SignedOut({ onSignedIn }: { onSignedIn: () => void }) {
  const pathname = usePathname();
  const invite = useSearchParams().get("invite") ?? undefined;
  const supported = useSyncExternalStore(noop, browserSupportsWebAuthn, () => true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    setBusy(true);
    setError(null);
    const failed = invite ? await registerPasskey(invite) : await loginWithPasskey();
    if (failed) {
      setError(failed);
      setBusy(false);
      return;
    }
    // 초대 토큰을 주소에서 지우려고 화면 전체를 다시 불러온다
    if (invite) window.location.replace(pathname);
    else onSignedIn();
  }

  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="w-full max-w-[360px] text-center">
        <h1 className="text-[34px]">newb</h1>
        {invite ? (
          <p className="mt-3 text-muted">
            이 기기에 Passkey를 만들어요.
            <br />
            Face ID·지문·기기 암호로 확인하고, 다음부터는 이 Passkey로 로그인해요.
          </p>
        ) : (
          <p className="mt-3 text-muted">로그인이 필요해요.</p>
        )}
        {supported ? (
          <Button variant="primary" className="mt-6 w-full" onClick={go} disabled={busy}>
            <KeyRound />
            {busy ? "확인하는 중…" : invite ? "이 기기에 Passkey 만들기" : "Passkey로 로그인"}
          </Button>
        ) : (
          <p className="mt-6 text-danger">이 브라우저는 Passkey를 지원하지 않아요.</p>
        )}
        {error && (
          <p role="alert" className="mt-3 text-danger">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
