"use client";

import type { WikiPage } from "@/lib/types";
import type { WikiComment } from "@/lib/wikiTypes";
import type { WikiData, WorkspaceSnapshot } from "@/lib/workspace";
import { NOW } from "@/lib/today";
import { mutate, newClientId, useWorkspace } from "@/components/workspace/store";
import * as actions from "@/lib/api";

/**
 * 위키 스토어 — 작업공간 스토어 위의 얇은 층.
 * 페이지·원본·주석은 작업공간에 있고, 글을 고치는 것은 업무 가이드의 채팅이다.
 */
export type WikiState = WikiData;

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

/* ───────── 변경 ───────── */

const withWiki = (fn: (w: WikiState) => WikiState) => (s: WorkspaceSnapshot) => ({ ...s, wiki: fn(s.wiki) });

export function toggleFavorite({ slug, starred }: WikiPage) {
  void mutate(
    withWiki((w) => ({ ...w, pages: w.pages.map((p) => (p.slug === slug ? { ...p, starred: starred ? undefined : true } : p)) })),
    () => actions.starPage(slug, !starred),
  );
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
      comments: w.comments.map((c) => (c.id === id ? { ...c, text: text.trim() } : c)),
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
