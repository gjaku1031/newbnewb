"use client";

import { useCallback, useEffect, useState } from "react";
import { get } from "@/lib/api";
import type { SettingsDetails } from "@/lib/settingsDetails";
import { AccountSettings, DataSettings } from "./AccountSettings";
import { AiSettings } from "./AiSettings";
import { ClaudeSettings } from "./ClaudeSettings";

/** 서버 값이 필요한 설정들 (Claude 연결·API 상태·로그인 기기·데이터) — 한 번에 불러와 나눠 보여준다 */
export function ServerSettings() {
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

  // /settings#claude 로 들어오면 구역이 그려진 뒤에 그 자리로
  const ready = details !== null;
  useEffect(() => {
    if (ready && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [ready]);

  const error = failed && (
    <p role="alert" className="text-[13.5px] text-danger">
      설정을 불러오지 못했어요. 새로고침해 주세요.
    </p>
  );
  if (!details) return error || null;
  return (
    <>
      {error}
      <ClaudeSettings mcpUrl={details.mcpUrl} connections={details.connections} onChange={load} />
      <AiSettings {...details.claude} />
      <AccountSettings passkeys={details.passkeys} onChange={load} />
      <DataSettings {...details.sources} />
    </>
  );
}
