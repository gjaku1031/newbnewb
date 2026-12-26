"use client";

import { useState } from "react";
import clsx from "clsx";
import { clockOf, DAY_END, DAY_START, lengthOf, LOG_STATES, logStateLabel, STEP, type LogEntry } from "@/lib/workLog";
import { Button, fieldClass, Seg, smallClass } from "@/components/ui";

const times = (from: number, to: number) => Array.from({ length: (to - from) / STEP + 1 }, (_, i) => from + i * STEP);
const selectClass = "min-h-12 rounded-xl border border-line-strong bg-surface px-3 py-1.5 text-[16px] tabular";

/** 한 가지 일을 적는 칸: 시각, 한 일, 상태 */
export function EntryForm({ entry, isNew, error, onChange, onSave, onCancel, onDelete }: { entry: LogEntry; isNew: boolean; error: string | null; onChange: (part: Partial<LogEntry>) => void; onSave: () => void; onCancel: () => void; onDelete: () => void }) {
  const [touch] = useState(() => window.matchMedia("(pointer: coarse)").matches);
  return (
    <form
      aria-label={isNew ? "새로 적기" : "업무 고치기"}
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // 창은 그대로 두고 적던 칸만 닫는다
        e.preventDefault();
        onCancel();
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="시작 시각" className={selectClass} value={entry.start} onChange={(e) => onChange({ start: Number(e.target.value), end: Math.max(entry.end, Number(e.target.value) + STEP) })}>
          {times(DAY_START, DAY_END - STEP).map((m) => (
            <option key={m} value={m}>
              {clockOf(m)}
            </option>
          ))}
        </select>
        <span>부터</span>
        <select aria-label="끝 시각" className={selectClass} value={entry.end} onChange={(e) => onChange({ end: Number(e.target.value) })}>
          {times(entry.start + STEP, DAY_END).map((m) => (
            <option key={m} value={m}>
              {clockOf(m)}
            </option>
          ))}
        </select>
        <span className={clsx(smallClass, "tabular")}>{lengthOf(entry.end - entry.start)}</span>
      </div>
      <textarea
        key={entry.id}
        autoFocus
        aria-label="한 일"
        placeholder="무엇을 했나요?"
        maxLength={2000}
        value={entry.text}
        onChange={(e) => onChange({ text: e.target.value })}
        onKeyDown={(e) => {
          // 폰 자판의 Enter는 줄을 바꾼다
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || touch) return;
          e.preventDefault();
          onSave();
        }}
        className={clsx(fieldClass, "h-30 resize-y max-[56.2rem]:h-21")}
      />
      <Seg label="상태" value={entry.state} options={LOG_STATES.map((s) => [s, logStateLabel[s]] as const)} onChange={(state) => onChange({ state })} className="w-full" />
      {error && (
        <p role="alert" className="text-[15px] text-danger">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        {!isNew && (
          <Button size="sm" variant="ghost" className="text-danger!" onClick={onDelete}>
            지우기
          </Button>
        )}
        <Button size="sm" className="ml-auto" onClick={onCancel}>
          취소
        </Button>
        <Button size="sm" variant="primary" type="submit">
          저장
        </Button>
      </div>
    </form>
  );
}
