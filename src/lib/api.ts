"use client";

import type { Item, Source } from "@/lib/types";
import type { DraftKind, DraftKinds } from "@/lib/draftTypes";
import type { Tag } from "@/lib/items";
import type { RunnerView } from "@/lib/jobs";
import type { Note, Report } from "@/lib/kakaoTypes";
import { SCREEN_HEADER } from "@/lib/live";
import { runnerNotice } from "@/lib/runnerNotice";
import type { KeptWiki, WikiDraft } from "@/lib/wikiDraft";
import type { WikiComment } from "@/lib/wikiTypes";
import type { LogEntry, LogSend, WorkLogDay } from "@/lib/workLog";

/**
 * 서버 API 부르기. 화면은 정적 파일이라 데이터는 모두 여기(/api/…)로만 오간다.
 * 저장·삭제는 POST /api/rpc/<이름>에 인자 배열을 보낸다 (서버: src/worker/rpc.ts).
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/${path}`, { cache: "no-store", ...init });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, (body as { error?: string } | null)?.error ?? `HTTP ${res.status}`);
  return body as T;
}

/** 이 화면(탭)의 번호 */
export const SCREEN = crypto.randomUUID();

export const get = <T>(path: string) => request<T>(path);
export const post = <T>(path: string, body: unknown = {}) =>
  request<T>(path, { method: "POST", headers: { "Content-Type": "application/json", [SCREEN_HEADER]: SCREEN }, body: JSON.stringify(body) });
export const remove = (path: string) => request<unknown>(path, { method: "DELETE" });

const rpc =
  <A extends unknown[], R = void>(name: string) =>
  (...args: A) =>
    post<R>(`rpc/${name}`, args);

export type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };

/* ───────── 항목 ───────── */
export const saveItem = rpc<[item: Item]>("saveItem");
export const deleteItem = rpc<[id: string]>("deleteItem");
export const addTag = rpc<[tag: Tag]>("addTag");
export const removeTag = rpc<[id: string]>("removeTag");

/* ───────── 로그인 기기 ───────── */
export const removePasskey = rpc<[id: string], Result>("removePasskey");

/* ───────── 위키 ───────── */
export const addComment = rpc<[c: { id: string; slug: string; anchor: WikiComment["anchor"]; text: string }]>("addComment");
export const updateComment = rpc<[id: string, text: string]>("updateComment");
export const deleteComment = rpc<[id: string]>("deleteComment");

/* ───────── 원본 문서 ───────── */
type NewSource = Pick<Source, "id" | "title" | "type" | "fileType"> & { total: number };
const addSourceText = rpc<[id: string, part: number, text: string]>("addSourceText");
const finishSource = rpc<[source: NewSource & { parts: number; keepOnly?: boolean }]>("addSource");

/** 뽑은 글자를 4만 자씩 나눠 보내고(서버의 요청당 CPU 한도), 다 보낸 뒤 문서를 만든다 */
export async function addSource(source: NewSource & { keepOnly?: boolean }, text: string) {
  let parts = 0;
  for (let at = 0; at < text.length; ) {
    // 이모지처럼 두 칸짜리 글자의 가운데서 나누지 않는다
    const piece = text.slice(at, at + 40_000).replace(/(?<=[^])[\uD800-\uDBFF]$/, "");
    await addSourceText(source.id, parts++, piece);
    at += piece.length;
  }
  await finishSource({ ...source, parts });
}

/* ───────── 노트 · 카톡 알림 · 채팅방 · 보고 ───────── */
export const addNote = rpc<[note: Note]>("addNote");
export const deleteNote = rpc<[id: string]>("deleteNote");
export const orderNotes = rpc<[ids: string[]]>("orderNotes");
/** item: 고쳐서 넣을 때 */
export const acceptAlert = rpc<[id: string, item?: Item], { itemId?: string; slug?: string }>("acceptAlert");
export const rejectAlert = rpc<[id: string]>("rejectAlert");
export const reopenAlert = rpc<[id: string]>("reopenAlert");
export const seeAlerts = rpc<[]>("seeAlerts");
export const syncRooms = rpc<[], { ok: true; added: number } | { ok: false; error: string }>("syncRooms");
export const setRoom = rpc<[id: string, set: { registered: boolean; readDaily: boolean }]>("setRoom");
export const readRooms = rpc<[], { ok: true; count: number } | { ok: false; error: string }>("readRooms");
/** 같은 id로 다시 불러도 두 번 나가지 않는다 */
export const sendReport = rpc<[report: { id: string; text: string; roomIds: string[] }], Result<Report>>("sendReport");
export const retryReport = rpc<[id: string], Report | null>("retryReport");

/* ───────── 업무일지 ───────── */
export const loadLog = (day: string) => get<WorkLogDay>(`worklogs/${day}`);
export const saveLogEntry = rpc<[day: string, entry: LogEntry]>("saveLogEntry");
export const deleteLogEntry = rpc<[id: string]>("deleteLogEntry");
export const orderLog = rpc<[ids: string[]]>("orderLog");
export const saveLogWriter = rpc<[writer: string]>("saveLogWriter");
/** 나와의 채팅으로 보낸다. 같은 id로 다시 부르면 못 보낸 것만 나간다. content는 base64 */
export const sendWorkLog = rpc<[log: { id: string; day: string; text: string; file: { name: string; content: string } }], LogSend>("sendWorkLog");

/* ───────── 창에서 Claude에게 부탁 ───────── */
const askDraft = rpc<[draft: { kind: DraftKind; id: string; input: unknown }]>("askDraft");
/** 화면에 보인 초안 그대로 위키에 넣는다 */
export const keepWiki = rpc<[draft: WikiDraft], Result<KeptWiki>>("keepWiki");
export const undoWikiKeep = rpc<[id: string], boolean>("undoWikiKeep");

/** 답이 올 때까지 묻는다. 실행기가 멈춰 있으면 notice로 알리고 계속 기다린다. signal로 그만둔다 */
export async function askClaude<K extends DraftKind>(kind: K, input: DraftKinds[K]["input"], signal: AbortSignal, notice?: (text: string | null) => void): Promise<DraftKinds[K]["result"]> {
  const id = `d${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
  await askDraft({ kind, id, input });
  for (;;) {
    await new Promise((r) => setTimeout(r, 1200));
    signal.throwIfAborted();
    const { draft, runner } = await get<{ draft: { status: "processing" | "done" | "failed"; result: DraftKinds[K]["result"] }; runner: RunnerView }>(`drafts/${id}`);
    signal.throwIfAborted();
    if (draft.status === "done") return draft.result;
    if (draft.status === "failed") throw new Error("Claude가 답하지 못했어요. 다시 해 주세요.");
    notice?.(runnerNotice(runner).text);
  }
}

/* ───────── 설정 ───────── */
export const saveSettings = rpc<[s: { readTime: string }]>("saveSettings");

/* ───────── Claude에게 맡기는 일 ───────── */
export const starPage = rpc<[slug: string, on: boolean]>("starPage");
export const addMemo = rpc<[memo: { id: string; text: string }]>("addMemo");
export const retryMemo = rpc<[id: string]>("retryMemo");
export const deleteMemo = rpc<[id: string]>("deleteMemo");
export const organizeSource = rpc<[id: string]>("organizeSource");
