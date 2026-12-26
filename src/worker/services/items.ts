import { eq, sql } from "drizzle-orm";
import type { Tag } from "@/lib/items";
import type { Item } from "@/lib/types";
import { seoulToday } from "@/lib/today";
import { dtIn } from "../db/convert";
import { statement, type Db } from "../db/client";
import { items, itemSubItems, itemTags, itemWikiRefs, tags, wikiPages } from "../db/schema";

/**
 * 항목 하나를 통째로 저장하는 문장들 (하위 항목·태그·위키 연결은 갈아끼움).
 * 다른 쓰기와 한 batch로 묶을 수 있게 실행하지 않고 돌려준다.
 *
 * 하위 줄은 JSON 하나로 넘겨 json_each로 푼다 (문장당 값 100개 제한).
 * 태그·위키는 지금 있는 것만 이어 붙인다 — 그 사이 지워진 것을 가리켜도 저장 전체가 실패하지 않게.
 */
export function writeItem(db: Db, item: Item) {
  const update = {
    title: item.title,
    kind: item.kind,
    startAt: dtIn(item.start),
    endAt: dtIn(item.end),
    allDay: item.allDay ?? false,
    priority: item.priority ?? null,
    status: item.status ?? null,
    points: item.points ?? null,
    starred: item.starred ?? false,
    fromText: item.from ?? null,
    description: item.description ?? null,
    location: item.location ?? null,
    guide: item.guide ?? null,
  };
  const done = item.status === "done";
  const today = seoulToday();
  return [
    db
      .insert(items)
      .values({ id: item.id, createdOn: item.createdAt, doneOn: done ? today : null, ...update })
      .onConflictDoUpdate({ target: items.id, set: { ...update, doneOn: done ? sql`coalesce(${items.doneOn}, ${today})` : null } }),
    db.delete(itemSubItems).where(eq(itemSubItems.itemId, item.id)),
    db.delete(itemTags).where(eq(itemTags.itemId, item.id)),
    db.delete(itemWikiRefs).where(eq(itemWikiRefs.itemId, item.id)),
    statement(db, sql`insert into ${itemSubItems} (item_id, id, title, done, sort)
      select ${item.id}, value ->> 'id', value ->> 'title', value ->> 'done', key from json_each(${JSON.stringify(item.subItems)})`),
    statement(db, sql`insert into ${itemTags} (item_id, tag_id, sort)
      select ${item.id}, ${tags.id}, min(j.key) from json_each(${JSON.stringify(item.tags)}) j join ${tags} on ${tags.id} = j.value group by ${tags.id}`),
    statement(db, sql`insert into ${itemWikiRefs} (item_id, slug, sort)
      select ${item.id}, ${wikiPages.slug}, min(j.key) from json_each(${JSON.stringify(item.wikiRefs)}) j join ${wikiPages} on ${wikiPages.slug} = j.value group by ${wikiPages.slug}`),
  ] as const;
}

export async function saveItem(db: Db, item: Item) {
  await db.batch(writeItem(db, item));
}

export async function deleteItem(db: Db, id: string) {
  await db.delete(items).where(eq(items.id, id));
}

export async function addTag(db: Db, tag: Tag) {
  await db.insert(tags).values({ ...tag, sort: sql`(select coalesce(max(sort), -1) + 1 from ${tags})` });
}

/** 태그 삭제 — 항목에 붙은 태그는 FK cascade로 함께 빠진다 */
export async function removeTag(db: Db, id: string) {
  await db.delete(tags).where(eq(tags.id, id));
}
