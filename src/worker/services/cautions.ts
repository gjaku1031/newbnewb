import { eq, sql } from "drizzle-orm";
import type { Caution } from "@/lib/types";
import { nextReviewIn } from "@/lib/review";
import { statement, type Db } from "../db/client";
import { cautions, cautionTags, cautionWiki, tags, wikiPages } from "../db/schema";

/**
 * 주의할 점 하나를 통째로 저장하는 문장들 (위키·태그 연결은 갈아끼움, 없는 위키·태그는 건너뜀).
 * 다른 쓰기와 한 batch로 묶을 수 있게 실행하지 않고 돌려준다.
 */
export function writeCaution(db: Db, c: Caution) {
  const update = {
    point: c.point,
    wrong: c.wrong ?? null,
    byRole: c.by ?? null,
    nextReview: c.review.nextReview,
    intervalDays: c.review.intervalDays,
    archived: c.archived ?? false,
  };
  return [
    db
      .insert(cautions)
      .values({ id: c.id, createdOn: c.createdAt, sourceKind: c.source.kind, sourceId: c.source.id ?? null, ...update })
      .onConflictDoUpdate({ target: cautions.id, set: update }),
    db.delete(cautionWiki).where(eq(cautionWiki.cautionId, c.id)),
    db.delete(cautionTags).where(eq(cautionTags.cautionId, c.id)),
    statement(db, sql`insert into ${cautionWiki} (caution_id, slug, sort)
      select ${c.id}, ${wikiPages.slug}, min(j.key) from json_each(${JSON.stringify(c.wikiRefs)}) j join ${wikiPages} on ${wikiPages.slug} = j.value group by ${wikiPages.slug}`),
    statement(db, sql`insert into ${cautionTags} (caution_id, tag_id, sort)
      select ${c.id}, ${tags.id}, min(j.key) from json_each(${JSON.stringify(c.tags)}) j join ${tags} on ${tags.id} = j.value group by ${tags.id}`),
  ] as const;
}

export async function saveCaution(db: Db, c: Caution) {
  await db.batch(writeCaution(db, c));
}

export async function deleteCaution(db: Db, id: string) {
  await db.delete(cautions).where(eq(cautions.id, id));
}

/** 다시 봤어요 → 다음에 보여줄 날을 뒤로 (간격 2배, 최대 60일) */
export async function reviewCaution(db: Db, id: string): Promise<Caution["review"] | null> {
  const [c] = await db.select({ intervalDays: cautions.intervalDays }).from(cautions).where(eq(cautions.id, id));
  if (!c) return null;
  const review = nextReviewIn(c.intervalDays);
  await db.update(cautions).set(review).where(eq(cautions.id, id));
  return review;
}

/** 익혔어요 / 다시 알리기 */
export async function setCautionArchived(db: Db, id: string, archived: boolean) {
  await db.update(cautions).set({ archived }).where(eq(cautions.id, id));
}
