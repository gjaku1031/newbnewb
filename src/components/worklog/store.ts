"use client";

import { useSyncExternalStore } from "react";
import * as actions from "@/lib/api";
import type { LogEntry, WorkLogDay } from "@/lib/workLog";

/**
 * 업무일지의 하루치. 화면을 먼저 바꾸고 차례대로 저장한다.
 * 저장하지 못한 것은 버리지 않고 남겨 두었다가 '다시 저장'이나 다음 변경 때 이어서 보낸다 (같은 것을 두 번 보내도 결과가 같다).
 */
interface State {
  days: Record<string, WorkLogDay>;
  /** 불러오지 못한 날 */
  lost: string | null;
  saving: boolean;
  failed: boolean;
}
let state: State = { days: {}, lost: null, saving: false, failed: false };
const watchers = new Set<() => void>();
const set = (part: Partial<State>) => {
  state = { ...state, ...part };
  watchers.forEach((f) => f());
};
const watch = (f: () => void) => {
  watchers.add(f);
  return () => void watchers.delete(f);
};
export const useWorkLog = () =>
  useSyncExternalStore(
    watch,
    () => state,
    () => state,
  );
export const getLog = (day: string): WorkLogDay | undefined => state.days[day];

const waiting: (() => Promise<unknown>)[] = [];
/** 화면에서 바꾼 횟수. 불러오는 사이에 바뀌었으면 받은 값을 쓰지 않는다 */
let changes = 0;

export async function flush() {
  if (state.saving || !waiting.length) return;
  set({ saving: true, failed: false });
  try {
    while (waiting.length) {
      await waiting[0]();
      waiting.shift();
    }
    set({ saving: false });
  } catch (error) {
    console.error("[worklog] 저장 실패", error);
    set({ saving: false, failed: true });
  }
}

function change(day: string, apply: (log: WorkLogDay) => Partial<WorkLogDay>, save: () => Promise<unknown>) {
  const log = state.days[day];
  if (!log) return;
  changes++;
  set({ days: { ...state.days, [day]: { ...log, ...apply(log) } } });
  waiting.push(save);
  void flush();
}

/** 다른 기기에서 적었을 수 있어 열 때마다 다시 받는다 */
export async function loadLog(day: string) {
  const before = changes;
  try {
    const log = await actions.loadLog(day);
    if (changes === before && !waiting.length) set({ days: { ...state.days, [day]: log }, lost: state.lost === day ? null : state.lost });
  } catch (error) {
    console.error("[worklog] 불러오기 실패", error);
    if (!state.days[day]) set({ lost: day });
  }
}

export const putEntry = (day: string, entry: LogEntry) =>
  change(
    day,
    ({ entries }) => ({ entries: entries.some((e) => e.id === entry.id) ? entries.map((e) => (e.id === entry.id ? entry : e)) : [...entries, entry] }),
    () => actions.saveLogEntry(day, entry),
  );

export const removeEntry = (day: string, id: string) =>
  change(
    day,
    ({ entries }) => ({ entries: entries.filter((e) => e.id !== id) }),
    () => actions.deleteLogEntry(id),
  );

export const orderEntries = (day: string, entries: LogEntry[]) =>
  change(
    day,
    () => ({ entries }),
    () => actions.orderLog(entries.map((e) => e.id)),
  );

/** 담당자는 모든 날이 함께 쓴다. 적는 동안에는 화면만 바꾸고, 칸을 벗어날 때 저장한다 */
export const typeWriter = (writer: string) => {
  changes++;
  set({ days: Object.fromEntries(Object.entries(state.days).map(([day, log]) => [day, { ...log, writer }])) });
};
export const saveWriter = (writer: string) => {
  waiting.push(() => actions.saveLogWriter(writer));
  void flush();
};

export const markSent = (day: string, sentAt: string) => {
  const log = state.days[day];
  if (log) set({ days: { ...state.days, [day]: { ...log, sentAt } } });
};
