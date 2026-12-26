"use client";

import { FileText } from "lucide-react";
import type { LogSend, PartState } from "@/lib/workLog";
import { Pill } from "@/components/ui";

const PART: Record<PartState, [label: string, tone: "ok" | "warn" | "danger" | undefined]> = {
  sent: ["보냄", "ok"],
  sending: ["보내는 중", undefined],
  failed: ["못 보냄", "danger"],
  unknown: ["확인 필요", "warn"],
};
const State = ({ state }: { state: PartState }) => <Pill tone={PART[state][1]}>{PART[state][0]}</Pill>;

/** 나와의 채팅에 나간 모양과 결과 */
export function SentView({ send, text, fileName }: { send: LogSend; text: string; fileName: string }) {
  return (
    <div className="flex flex-col items-end gap-2.5 rounded-card bg-sunken p-4">
      <h3 className="self-center text-[14px] font-semibold">나와의 채팅</h3>
      <State state={send.text} />
      <p className="max-w-[92%] rounded-2xl rounded-tr-[4px] bg-accent-soft px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap">{text}</p>
      <State state={send.file} />
      <p className="flex max-w-[92%] items-center gap-3 rounded-2xl rounded-tr-[4px] bg-surface px-4 py-3">
        <FileText aria-hidden className="size-5 shrink-0 text-muted" strokeWidth={1.6} />
        <span className="font-semibold">{fileName}</span>
      </p>
    </div>
  );
}
