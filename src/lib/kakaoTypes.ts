import type { Priority } from "./types";

/** 노트, 알림, 채팅방, 보고 — 카톡과 이어지는 것들 */

/** 작업 화면 맨 위에 한 줄씩 보이는 것 */
export interface Note {
  id: string;
  text: string;
  /** 날짜 "YYYY-MM-DD" */
  at: string;
  /** Claude가 카톡에서 찾아 올린 것 */
  claude?: true;
  by?: string;
  quote?: string;
}

/** 카톡에서 읽은 것으로 하자고 하는 일 */
export type Proposal =
  | { kind: "note"; noteId: string; title: string }
  | { kind: "task"; title: string; start: string | null; end: string | null; priority: Priority }
  | { kind: "event"; title: string; date: string; time?: string; endTime?: string; place?: string }
  | { kind: "move"; title: string; itemId: string; date: string; time: string; endTime?: string }
  /** slug가 없으면 새 페이지 */
  | { kind: "wiki"; title: string; slug?: string };

export interface Alert {
  id: string;
  proposal: Proposal;
  state: "new" | "accepted" | "rejected";
  /** 노트에 바로 올린 것을 봤는지 */
  seen?: true;
  quote: string;
  /** 말한 사람의 직책이나 팀 */
  by: string;
  room: string;
  /** "YYYY-MM-DDTHH:mm" */
  saidAt: string;
  /** 수락해서 생긴 것 */
  itemId?: string;
  slug?: string;
}

export interface Room {
  /** Beeper의 방 번호 */
  id: string;
  name: string;
  /** "단체 8명", "1:1" */
  detail: string;
  registered?: true;
  readDaily?: true;
  /** 마지막 동기화에서 찾을 수 없었다 */
  missing?: true;
  /** 마지막 동기화에서 처음 나왔다 */
  fresh?: true;
}

/** sending: 보내는 중이거나, 보내다 끊겨 결과를 모름 */
export type SendState = "sending" | "sent" | "failed" | "unknown";
export interface Report {
  id: string;
  text: string;
  at: string;
  rooms: { id: string; name: string; state: SendState; error?: string }[];
}

export interface KakaoState {
  /** 방 목록을 마지막으로 가져온 때 */
  syncedAt?: string;
  /** 새 글을 마지막으로 읽은 때와 읽은 수 */
  readAt?: string;
  readCount?: number;
  readError?: string;
  /** Claude가 읽은 글을 정리하는 중 */
  reading: boolean;
}

/** 수락한 작업·일정의 상세에 남기는 원문 */
export const saidLine = (a: Pick<Alert, "by" | "saidAt" | "quote">) =>
  `카톡 · ${a.by} · ${Number(a.saidAt.slice(5, 7))}/${Number(a.saidAt.slice(8, 10))} ${a.saidAt.slice(11, 16)}\n“${a.quote}”`;

/** 메뉴의 빨간 숫자: 아직 고르지 않은 것 + 아직 안 본 새 노트 */
export const waitingAlerts = (alerts: Alert[]) => alerts.filter((a) => (a.proposal.kind === "note" ? !a.seen : a.state === "new")).length;
