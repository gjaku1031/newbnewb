"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui";
import { get } from "@/lib/api";
import { seoulToday } from "@/lib/today";
import type { WorkspaceSnapshot } from "@/lib/workspace";

/** 서버에 저장된 위키를 새로 받아 zip으로 묶어 내려받는다 */
export function ExportWikiButton() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const [{ wiki }, { wikiZip }] = await Promise.all([get<WorkspaceSnapshot>("workspace"), import("@/lib/wikiExport")]);
      const { bytes, filename } = wikiZip(wiki, seoulToday());
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      // Safari는 바로 지우면 내려받기가 끊긴다
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      console.error("[wiki] 내보내기 실패", error);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {failed && (
        <span role="alert" className="text-danger">
          내보내지 못했어요
        </span>
      )}
      <Button size="sm" onClick={run} disabled={busy}>
        <Download />
        {busy ? "만드는 중…" : "내보내기"}
      </Button>
    </span>
  );
}
