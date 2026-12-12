"use client";

import type { Caution, Item, Source, WikiReview } from "@/lib/types";
import type { Tag } from "@/lib/items";
import type { Revision, WikiComment } from "@/lib/wikiTypes";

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

export const get = <T>(path: string) => request<T>(path);
export const post = <T>(path: string, body: unknown = {}) =>
  request<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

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
/** 이번에 반영했으면 true. 그 사이 문서가 바뀌었으면 false (변경은 확인 대기로 돌아간다) */
export const applyRevision = rpc<[id: string], boolean>("applyRevision");
export const cancelRevision = rpc<[id: string]>("cancelRevision");
export const addComment = rpc<[c: { id: string; slug: string; anchor: WikiComment["anchor"]; text: string }]>("addComment");
export const updateComment = rpc<[id: string, text: string]>("updateComment");
export const deleteComment = rpc<[id: string]>("deleteComment");
export const markReviewed = rpc<[slug: string], { prev: WikiReview; next: WikiReview }>("markReviewed");
export const setReview = rpc<[slug: string, review: WikiReview]>("setReview");

/* ───────── 원본 문서 ───────── */
type NewSource = Pick<Source, "id" | "title" | "type" | "fileType"> & { total: number };
const addSourceText = rpc<[id: string, part: number, text: string]>("addSourceText");
const finishSource = rpc<[source: NewSource & { parts: number }]>("addSource");

/** 뽑은 글자를 4만 자씩 나눠 보내고(서버의 요청당 CPU 한도), 다 보낸 뒤 문서를 만든다 */
export async function addSource(source: NewSource, text: string) {
  let parts = 0;
  for (let at = 0; at < text.length; ) {
    // 이모지처럼 두 칸짜리 글자의 가운데서 나누지 않는다
    const piece = text.slice(at, at + 40_000).replace(/(?<=[^])[\uD800-\uDBFF]$/, "");
    await addSourceText(source.id, parts++, piece);
    at += piece.length;
  }
  await finishSource({ ...source, parts });
}

/* ───────── 질문 · 재배치 · 주의할 점 · 설정 ───────── */
export const setQuestionFeedback = rpc<[id: string, feedback: "up" | "down" | null]>("setQuestionFeedback");
export const answerMissing = rpc<[id: string, index: number, answer: string]>("answerMissing");
export const applyReschedule = rpc<[id: string, acceptedItemIds: string[]], number>("applyReschedule");
export const saveCaution = rpc<[c: Caution]>("saveCaution");
export const deleteCaution = rpc<[id: string]>("deleteCaution");
export const reviewCaution = rpc<[id: string], Caution["review"] | null>("reviewCaution");
export const setCautionArchived = rpc<[id: string, archived: boolean]>("setCautionArchived");
export const saveDashboardSettings = rpc<[s: { morningTime: string; days: number[] }]>("saveDashboardSettings");

/*
 * ───────── 아래는 서버 쪽을 아직 옮기지 않았다 (docs/CLOUDFLARE.md의 C·D) ─────────
 * 지금은 서버가 501을 돌려주고, 화면은 저장 실패로 되돌린다.
 */
export const requestClaudeEdit = rpc<[slug: string], Revision | null>("requestClaudeEdit");
export const addMemo = rpc<[memo: { id: string; text: string }]>("addMemo");
export const retryMemo = rpc<[id: string]>("retryMemo");
export const deleteMemo = rpc<[id: string]>("deleteMemo");
export const retryOrganizeSource = rpc<[id: string]>("retryOrganizeSource");
const makeBriefing = rpc<[], { ok: true; rescheduled: boolean } | { ok: false; error: string }>("generateBriefingNow");
/** 부르는 화면이 오류를 문구로 보여주므로 던지지 않고 돌려준다 */
export const generateBriefingNow = () =>
  makeBriefing().catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "브리핑을 만들지 못했어요" }));
export const disconnectClaude = rpc<[grantId: string]>("disconnectClaude");
