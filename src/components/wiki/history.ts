"use client";

import { useEffect, useSyncExternalStore } from "react";
import { get } from "@/lib/api";
import type { Revision } from "@/lib/wikiTypes";

/**
 * 문서의 변경 이력 전문 — 크기가 계속 늘어 작업공간에 넣지 않고 문서를 열 때 받는다.
 * 한 번 받은 것은 두었다가 다시 열 때 먼저 보여주고, 그 사이 바뀐 것은 다시 받아 바꾼다.
 */
interface History {
  revisions?: Revision[];
  failed?: boolean;
}

const histories = new Map<string, History>();
const requests = new Map<string, number>();
const listeners = new Set<() => void>();
const NOTHING: History = {};

function set(slug: string, next: History) {
  histories.set(slug, next);
  listeners.forEach((l) => l());
}

export const historyOf = (slug: string): History => histories.get(slug) ?? NOTHING;

export async function loadHistory(slug: string) {
  const request = (requests.get(slug) ?? 0) + 1;
  requests.set(slug, request);
  const next = await get<Revision[]>(`wiki/${slug}/revisions`).then(
    (revisions): History => ({ revisions: revisions.sort((a, b) => b.version - a.version) }),
    (error: unknown): History => {
      console.error("[wiki] 변경 이력 불러오기 실패", error);
      return { ...historyOf(slug), failed: true };
    },
  );
  // 늦게 온 옛 응답은 버린다
  if (requests.get(slug) === request) set(slug, next);
}

/** historyAt(작업공간에 오는 값)이 바뀌면 다시 받는다 */
export function useHistory(slug: string, historyAt: string | undefined): History {
  useEffect(() => void loadHistory(slug), [slug, historyAt]);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => historyOf(slug),
    () => NOTHING,
  );
}
