import type { D1Database } from "@cloudflare/workers-types";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import { MAX_TEXT_CHARS } from "@/lib/extract";
import { seoulToday } from "@/lib/today";
import type { SourceInput } from "@/worker/validation";
import type { Db } from "../db/client";
import { guard, isGuardFailure } from "../db/guard";
import { sources, sourceTexts } from "../db/schema";
import { inSeconds } from "../db/time";
import { enqueue } from "../jobs/queue";
import { HttpError } from "../http";

/**
 * 원본 문서 — 글자만 저장한다 (원본 파일은 보관하지 않음). 글자는 브라우저가 뽑아 보낸다.
 * 조각을 모두 보낸 뒤(addSourceText) 문서를 만든다(addSource). 그 전에 끊기면 문서는 보이지 않는다.
 * 같은 id로 다시 보내도 한 번만 남는다 (응답을 못 받아 다시 누른 경우).
 * 위키로 정리하는 일은 Claude 작업(wikiJobs.ts)으로 함께 맡긴다. 업무에 붙인 문서는 두기만 한다(waiting).
 */

export async function addSourceText(db: Db, sourceId: string, part: number, text: string) {
  await db.insert(sourceTexts).values({ sourceId, part, text }).onConflictDoNothing();
}

export async function addSource(db: Db, { total, parts, keepOnly, ...meta }: z.infer<typeof SourceInput>) {
  const cut = total > MAX_TEXT_CHARS ? `앞 30만 자만 저장했어요 (전체 ${total.toLocaleString("en")}자)` : undefined;
  const mine = sql`from source_texts t where t.source_id = ${meta.id}`;
  try {
    await db.batch([
      guard(db, sql`(select count(*) ${mine}) = ${parts}`),
      db
        .insert(sources)
        .values({
          ...meta,
          addedOn: seoulToday(),
          sizeBytes: sql`(select sum(length(cast(t.text as blob))) ${mine})`,
          wikiStatus: keepOnly ? "waiting" : "processing",
          wikiResult: cut ? { created: [], updated: [], cut } : null,
        })
        .onConflictDoNothing(),
      ...(keepOnly ? [] : [enqueue(db, { kind: "newb.source", ref: meta.id })]),
      // 하루 넘게 문서가 안 생긴 조각 치우기. 주인 없는 조각을 색인으로 먼저 찾는다 — 날짜부터 보면 저장된 글자를 모두 훑는다 (날짜가 긴 글자 뒤에 있음)
      db.delete(sourceTexts).where(
        sql`source_id in (select t.source_id from source_texts t where not exists (select 1 from sources s where s.id = t.source_id)) and created_at < ${inSeconds(-86_400)}`,
      ),
    ]);
  } catch (error) {
    if (isGuardFailure(error)) throw new HttpError(409, "글자가 다 오지 않았어요");
    throw error;
  }
}

/** 저장한 글자 내려받기 (GET /api/sources/<id>/text) */
export async function sourceText(d1: D1Database, id: string) {
  const { results } = await d1
    .prepare("select s.title, t.text from sources s join source_texts t on t.source_id = s.id where s.id = ? order by t.part")
    .bind(id)
    .all<{ title: string; text: string }>();
  if (results.length === 0) throw new HttpError(404, "저장된 글자가 없어요");
  return new Response(results.map((r) => r.text).join(""), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`${results[0].title}.txt`)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}
