import type { Options } from "@/components/Dropdown";
import { PriorityBadge, priorityLabel, StatusBadge } from "@/components/ui";
import { PRIORITY_ORDER, STATUSES, type Tag } from "@/lib/items";
import type { ItemStatus, Priority, WikiPage } from "@/lib/types";

/** 항목을 고치는 드롭다운들의 목록 */

export const STATUS_OPTIONS: Options<ItemStatus> = STATUSES.map((s) => [s, <StatusBadge key={s} status={s} />]);

export const PRIORITY_OPTIONS: Options<Priority> = PRIORITY_ORDER.map((p) => [
  p,
  <span key={p} className="flex items-center gap-2.5">
    <PriorityBadge p={p} /> {priorityLabel[p]}
  </span>,
]);

export const tagOptions = (tags: Tag[]): Options<string> =>
  tags.map((t) => [
    t.id,
    <span key={t.id} className="flex items-center gap-2">
      <span aria-hidden style={{ background: t.color }} className="size-2 shrink-0 rounded-full" />
      {t.label}
    </span>,
  ]);

export const wikiOptions = (pages: WikiPage[]): Options<string> =>
  pages.map((p) => [
    p.slug,
    <span key={p.slug}>
      {p.title}
      <span className="block text-[14px] font-normal text-muted">{p.category}</span>
    </span>,
  ]);
