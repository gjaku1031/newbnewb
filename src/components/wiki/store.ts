"use client";

import type { WikiPage } from "@/lib/types";
import type { Revision, WikiComment } from "@/lib/wikiTypes";
import type { WikiData, WorkspaceSnapshot } from "@/lib/workspace";
import { NOW } from "@/lib/today";
import { historyOf } from "./history";
import { applyLocal, getWorkspace, mutate, newClientId, refresh, useWorkspace } from "@/components/workspace/store";
import * as actions from "@/lib/api";

/**
 * 위키 스토어 — 작업공간 스토어 위의 얇은 층.
 * 페이지·원본·진행 중인 변경·주석은 작업공간에, 변경 이력 전문은 history.ts에.
 * 검토(모순 찾기)는 서버가 돌린다.
 */
export type WikiState = WikiData;

export const getWikiState = (): WikiState => getWorkspace().wiki;

export function useWiki(): WikiState {
  return useWorkspace((s) => s.wiki);
}

/* ───────── 조회 ───────── */

export const findPage = (s: WikiState, slug: string) => s.pages.find((p) => p.slug === slug);

/** 지금 반영된 페이지 (스토어에 없으면 넘겨받은 값) */
export function effectivePage(s: WikiState, base: WikiPage): WikiPage {
  return findPage(s, base.slug) ?? base;
}

export const commentsOf = (s: WikiState, slug: string) =>
  s.comments.filter((c) => c.slug === slug).sort((a, b) => a.at.localeCompare(b.at));

export const openComments = (s: WikiState, slug: string) => commentsOf(s, slug).filter((c) => c.status === "open");

/** 검토 중이거나 확인을 기다리는 변경 (나중 버전부터) */
export const pendingRevisions = (s: WikiState) =>
  s.revisions.filter((r) => r.status === "pending" || r.status === "reviewing").sort((a, b) => b.version - a.version);

/* ───────── 변경 ───────── */

const withWiki = (fn: (w: WikiState) => WikiState) => (s: WorkspaceSnapshot) => ({ ...s, wiki: fn(s.wiki) });

/** 반영. 링크·이력도 함께 바뀌고, 그 사이 문서가 바뀌었으면 서버가 확인 대기로 돌리므로 끝나면 다시 불러온다 */
export async function applyRevision(id: string) {
  await mutate(
    withWiki((w) => {
      const r = w.revisions.find((x) => x.id === id);
      if (!r) return w;
      const after = historyOf(r.slug).revisions?.find((x) => x.id === id)?.after;
      return {
        ...w,
        // 바뀔 내용은 이력에 있다 (아직 못 받았으면 서버 값이 올 때 바뀐다)
        pages: w.pages.map((p) => (p.slug === r.slug && after ? { ...p, ...after, updatedAt: NOW.slice(0, 10) } : p)),
        revisions: w.revisions.map((x) => (x.id === id ? { ...x, status: "applied" } : x)),
        // 반영되면 주석은 닫힘
        comments: w.comments.map((c) => (c.revisionId === id ? { ...c, status: "applied" } : c)),
      };
    }),
    () => actions.applyRevision(id),
  );
  await refresh();
}

export async function cancelRevision(id: string) {
  await mutate(
    withWiki((w) => ({
      ...w,
      revisions: w.revisions.map((r) => (r.id === id ? { ...r, status: "cancelled" } : r)),
      // 취소되면 주석은 다시 열림
      comments: w.comments.map((c) => (c.revisionId === id ? { ...c, status: "open", revisionId: undefined } : c)),
    })),
    () => actions.cancelRevision(id),
  );
  await refresh();
}

/* ───────── 주석 ───────── */

export function addComment(slug: string, anchor: WikiComment["anchor"], text: string): WikiComment {
  const c: WikiComment = { id: newClientId("c-"), slug, anchor, text: text.trim(), at: NOW, status: "open" };
  void mutate(
    withWiki((w) => ({ ...w, comments: [...w.comments, c] })),
    () => actions.addComment({ id: c.id, slug, anchor, text: c.text }),
  );
  return c;
}

export function updateComment(id: string, text: string) {
  void mutate(
    withWiki((w) => ({
      ...w,
      comments: w.comments.map((c) => (c.id === id ? { ...c, text: text.trim(), note: undefined } : c)),
    })),
    () => actions.updateComment(id, text),
  );
}

export function deleteComment(id: string) {
  void mutate(
    withWiki((w) => ({ ...w, comments: w.comments.filter((c) => c.id !== id) })),
    () => actions.deleteComment(id),
  );
}

/**
 * 열린 주석을 한 번에 Claude에게 넘김 → 고친 새 버전(작성자 Claude) → 모순 검토.
 * 바뀐 게 없으면 버전을 만들지 않고 주석에 메모만 남긴다. 결과는 서버에서 다시 불러온다.
 */
export async function requestClaudeEdit(slug: string): Promise<Revision | null> {
  const r = await mutate(null, () => actions.requestClaudeEdit(slug));
  await refresh();
  return r ?? null;
}

/* ───────── 복습 ───────── */

const setPageReview = (slug: string, review: WikiPage["review"]) =>
  withWiki((w) => ({ ...w, pages: w.pages.map((p) => (p.slug === slug ? { ...p, review } : p)) }));

/** 복습했음 → 다음 복습일이 뒤로 밀린다. 되돌리기용으로 이전 값을 돌려준다 */
export async function markReviewed(slug: string) {
  const prev = findPage(getWikiState(), slug)?.review;
  const res = await mutate(null, () => actions.markReviewed(slug));
  if (res) applyLocal(setPageReview(slug, res.next));
  return prev && res ? { prev, next: res.next } : null;
}

export function undoReviewed(slug: string, prev: WikiPage["review"]) {
  void mutate(setPageReview(slug, prev), () => actions.setReview(slug, prev));
}
