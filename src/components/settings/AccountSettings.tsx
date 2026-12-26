"use client";

import { useCallback, useEffect, useState } from "react";
import { get } from "@/lib/api";
import { utcToKst } from "@/lib/kst";
import type { SettingsDetails } from "@/lib/settingsDetails";
import { SettingsSection } from "./Section";
import { PasskeyControls } from "./PasskeyControls";

/** 등록한 Passkey 목록·기기 추가와 삭제. 목록은 서버에서 따로 불러온다 */
export function AccountSettings() {
  const [details, setDetails] = useState<SettingsDetails | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(
    () =>
      get<SettingsDetails>("settings").then(
        (d) => {
          setDetails(d);
          setFailed(false);
        },
        () => setFailed(true),
      ),
    [],
  );
  useEffect(() => void load(), [load]);

  // /settings#account 로 들어오면 구역이 그려진 뒤에 그 자리로
  const ready = details !== null;
  useEffect(() => {
    if (ready && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [ready]);

  const error = failed && (
    <p role="alert" className="text-danger">
      설정을 불러오지 못했어요. 새로고침해 주세요.
    </p>
  );
  if (!details) return error || null;
  const rows = details.passkeys.map((p) => ({
    id: p.id,
    name: p.name,
    added: utcToKst(p.createdAt)!.slice(0, 10),
    lastUsed: utcToKst(p.lastUsedAt),
    synced: p.backedUp,
    current: p.current,
    role: p.role,
  }));
  return (
    <>
      {error}
      <SettingsSection
        id="account"
        title="로그인"
        description="iCloud 키체인·Google 비밀번호 관리자에 저장된 Passkey는 같은 계정의 다른 기기에서도 쓸 수 있어요. 다른 기기라면 로그인 창에서 휴대폰(QR)으로 로그인한 뒤 여기서 그 기기를 추가하세요."
      >
        <PasskeyControls rows={rows} onChange={load} />
      </SettingsSection>
    </>
  );
}
