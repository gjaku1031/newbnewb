"use client";

import type { Alert, Note, Report, Room } from "@/lib/kakaoTypes";
import type { Item } from "@/lib/types";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import { TODAY } from "@/lib/today";
import { applyLocal, getWorkspace, mutate, newClientId, refresh, useWorkspace } from "@/components/workspace/store";
import * as actions from "@/lib/api";

/** 노트·알림·채팅방·보고 — 작업공간 스토어 위의 얇은 층 */

export const useNotes = () => useWorkspace((s) => s.notes);
export const useAlerts = () => useWorkspace((s) => s.alerts);
export const useRooms = () => useWorkspace((s) => s.rooms);
export const useReports = () => useWorkspace((s) => s.reports);
export const useKakao = () => useWorkspace((s) => s.kakao);

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : "하지 못했어요. 다시 해 주세요.");

/* ───────── 노트 ───────── */
const withNotes = (fn: (list: Note[]) => Note[]) => (s: WorkspaceSnapshot) => ({ ...s, notes: fn(s.notes) });

export function addNote(note: Pick<Note, "text"> & Partial<Note>) {
  const next: Note = { id: newClientId("t"), at: TODAY, ...note };
  void mutate(withNotes((l) => [next, ...l.filter((n) => n.id !== next.id)]), () => actions.addNote(next));
}

export function orderNotes(ids: string[]) {
  const at = (n: Note) => ids.indexOf(n.id);
  void mutate(withNotes((l) => [...l].sort((a, b) => at(a) - at(b))), () => actions.orderNotes(ids));
}

/** 지우고, 되돌리는 함수를 돌려준다 (있던 자리로) */
export function deleteNote(id: string): () => void {
  const before = getWorkspace().notes;
  const note = before.find((n) => n.id === id);
  void mutate(withNotes((l) => l.filter((n) => n.id !== id)), () => actions.deleteNote(id));
  return () => {
    if (!note) return;
    const ids = before.map((n) => n.id);
    void mutate(
      withNotes((l) => [...l, note].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))),
      async () => {
        await actions.addNote(note);
        await actions.orderNotes(ids);
      },
    );
  };
}

/* ───────── 알림 ───────── */
const withAlert = (id: string, part: Partial<Alert>) => (s: WorkspaceSnapshot) => ({ ...s, alerts: s.alerts.map((a) => (a.id === id ? { ...a, ...part } : a)) });

/** 수락. 들어간 작업·일정·위키는 서버가 만들므로 다시 받는다. 못 했으면 까닭을 돌려준다 */
export async function acceptAlert(id: string, item?: Item): Promise<{ error?: string }> {
  try {
    const made = await actions.acceptAlert(id, item);
    applyLocal(withAlert(id, { state: "accepted", ...made }));
    return {};
  } catch (error) {
    return { error: reasonOf(error) };
  } finally {
    await refresh();
  }
}
export const rejectAlert = (id: string) => void mutate(withAlert(id, { state: "rejected" }), () => actions.rejectAlert(id));
export const reopenAlert = (id: string) => void mutate(withAlert(id, { state: "new" }), () => actions.reopenAlert(id));
export const seeAlerts = () => void mutate((s) => ({ ...s, alerts: s.alerts.map((a) => (a.proposal.kind === "note" ? { ...a, seen: true as const } : a)) }), actions.seeAlerts);

/** 매일 읽기를 지금 한 번. 새 글이 있으면 정리가 끝날 때까지 화면이 저절로 묻는다 */
export async function readRooms(): Promise<string> {
  try {
    const r = await actions.readRooms();
    await refresh();
    return !r.ok ? r.error : r.count ? `새 글 ${r.count}개를 읽고 있어요` : "새 글이 없어요";
  } catch (error) {
    return reasonOf(error);
  }
}

/* ───────── 채팅방 ───────── */
export async function syncRooms(): Promise<string> {
  try {
    const r = await actions.syncRooms();
    await refresh();
    return !r.ok ? r.error : r.added ? `새 방 ${r.added}개` : "새 방 없음";
  } catch (error) {
    return reasonOf(error);
  }
}
export function setRoom(id: string, set: { registered: boolean; readDaily: boolean }) {
  const part: Partial<Room> = { registered: set.registered || undefined, readDaily: (set.registered && set.readDaily) || undefined };
  void mutate((s) => ({ ...s, rooms: s.rooms.map((r) => (r.id === id ? { ...r, ...part } : r)) }), () => actions.setRoom(id, set));
}

/* ───────── 보고 ───────── */
/** 서버가 돌려준 결과를 이력에 넣는다 */
export const keepReport = (report: Report) => applyLocal((s) => ({ ...s, reports: s.reports.some((r) => r.id === report.id) ? s.reports.map((r) => (r.id === report.id ? report : r)) : [report, ...s.reports] }));
