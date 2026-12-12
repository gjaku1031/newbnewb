"use client";

import { useState } from "react";
import { Download } from "lucide-react";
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
    <span className="flex items-center gap-2">
      {failed && <span className="text-[12.5px] text-danger">내보내지 못했어요</span>}
      <button
        type="button"
        onClick={run}
        disabled={busy}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-[13px] font-medium hover:bg-sunken disabled:opacity-50"
      >
        <Download className="size-3.5" />
        {busy ? "만드는 중…" : "내보내기"}
      </button>
    </span>
  );
}
