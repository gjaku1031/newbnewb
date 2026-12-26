"use client";

import type { Item } from "@/lib/types";
import type { Tag } from "@/lib/items";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import { TODAY } from "@/lib/today";
import { getWorkspace, mutate, newClientId, useWorkspace } from "@/components/workspace/store";
import * as actions from "@/lib/api";

/**
 * 항목·태그 스토어 — 작업공간 스토어 위의 얇은 층.
 * 화면을 먼저 바꾸고 서버에 저장한다 (실패하면 서버 값으로 되돌림).
 */

export function useItems(): Item[] {
  return useWorkspace((s) => s.items);
}

export function useTags(): Tag[] {
  return useWorkspace((s) => s.tags);
}

export function useItem(id: string): Item | undefined {
  return useWorkspace((s) => s.items.find((i) => i.id === id));
}

const withItems = (fn: (items: Item[]) => Item[]) => (s: WorkspaceSnapshot) => ({ ...s, items: fn(s.items) });

export function updateItem(id: string, fn: (i: Item) => Item) {
  const cur = getWorkspace().items.find((i) => i.id === id);
  if (!cur) return;
  const next = fn(cur);
  void mutate(
    withItems((items) => items.map((i) => (i.id === id ? next : i))),
    () => actions.saveItem(next),
  );
}

export function addItem(item: Omit<Item, "id" | "createdAt">): string {
  const next: Item = { ...item, id: newClientId("n"), createdAt: TODAY };
  void mutate(
    withItems((items) => [...items, next]),
    () => actions.saveItem(next),
  );
  return next.id;
}

export const toggleStar = (i: Item): Item => ({ ...i, starred: i.starred ? undefined : true });

/** 지운 것을 되돌린다 */
export function restoreItem(item: Item) {
  void mutate(
    withItems((items) => [...items.filter((i) => i.id !== item.id), item]),
    () => actions.saveItem(item),
  );
}

export function deleteItem(id: string) {
  void mutate(
    withItems((items) => items.filter((i) => i.id !== id)),
    () => actions.deleteItem(id),
  );
}

export function addTag(label: string, color: string) {
  const tag: Tag = { id: newClientId("tag-"), label, color };
  void mutate(
    (s) => ({ ...s, tags: [...s.tags, tag] }),
    () => actions.addTag(tag),
  );
}

export function removeTag(id: string) {
  void mutate(
    (s) => ({
      ...s,
      tags: s.tags.filter((t) => t.id !== id),
      items: s.items.map((i) => (i.tags.includes(id) ? { ...i, tags: i.tags.filter((t) => t !== id) } : i)),
    }),
    () => actions.removeTag(id),
  );
}

/** 하위 항목이 바뀌면 상태를 맞춘다: 하나라도 체크하면 진행, 모두 체크하면 리뷰. 완료는 사람이 직접 누른다 */
export function withSubItems(i: Item, subItems: Item["subItems"]): Item {
  let status = i.status;
  if (subItems.length > 0) {
    const all = subItems.every((s) => s.done);
    const any = subItems.some((s) => s.done);
    if (all) status = status === "done" ? "done" : "review";
    else if (status === "done" || status === "review" || (any && status === "todo")) status = "doing";
  }
  return { ...i, subItems, status };
}
