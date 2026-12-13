"use client";

import { useState, useTransition } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui";
import type { MorningBriefing } from "@/lib/types";
import { useClaudeEnabled, useDashboardSettings } from "@/components/workspace/hooks";
import { refresh } from "@/components/workspace/store";
import * as actions from "@/lib/api";

const DAY_LABEL = ["일", "월", "화", "수", "목", "금", "토"];

/** 날짜 바로 아래의 브리핑: 인사 한 줄 + 만든 시각, 없으면 언제 만들어지는지와 '지금 만들기' */
export function BriefingLine({ morning }: { morning: MorningBriefing | null }) {
  const claude = useClaudeEnabled();
  const settings = useDashboardSettings();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  const make = () =>
    start(async () => {
      setMessage(null);
      const r = await actions.generateBriefingNow();
      if (!r.ok) setMessage(r.error);
      else if (r.rescheduled) setMessage("일이 몰린 곳이 있어 재배치 제안도 만들었어요.");
      await refresh();
    });

  const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => settings.days.includes(d)).map((d) => DAY_LABEL[d]).join("·");
  return (
    <>
      {morning ? (
        <>
          <p className="mt-2 font-serif text-[18px] leading-relaxed">{morning.greeting || "오늘 브리핑이에요."}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-0.5 text-[14px] text-muted">
            {morning.generatedAt.slice(11, 16)}에 만듦
            <Button size="sm" variant="ghost" onClick={make} disabled={pending || !claude} title="지금 상태로 다시 만들기">
              {pending ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}
              {pending ? "만드는 중" : "다시 만들기"}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-2 text-muted">
            {days ? `아직 오늘 브리핑이 없어요. ${days} ${settings.morningTime}에 Claude가 만들어요.` : "브리핑 요일이 꺼져 있어요 (설정 → 대시보드 알림)."}
          </p>
          <Button size="sm" className="mt-2.5" onClick={make} disabled={pending || !claude}>
            {pending && <LoaderCircle className="animate-spin" />}
            {pending ? "만드는 중… (1분 정도)" : "지금 만들기"}
          </Button>
        </>
      )}
      {!claude && <p className="mt-1 text-[14px] text-danger">아직 Claude가 브리핑을 만들 수 없어요. 준비 중이에요.</p>}
      {message && (
        <p role="status" className="mt-1 text-[14px] text-muted">
          {message}
        </p>
      )}
    </>
  );
}
