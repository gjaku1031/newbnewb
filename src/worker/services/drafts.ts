import { and, eq, sql } from "drizzle-orm";
import type { DraftKind } from "@/lib/draftTypes";
import type { Db } from "../db/client";
import { drafts } from "../db/schema";
import { inSeconds } from "../db/time";
import { enqueue, NO_RUNNER, RUNNER_QUERY } from "../jobs/queue";
import { BadResult, type WorkerKind } from "../jobs/types";

/** 저장하지 않은 창에서 Claude에게 부탁한 것. 답은 여기 잠깐 두고, 창이 받아 간 뒤 사람이 저장해야 남는다 */

export async function askDraft(db: Db, kind: DraftKind, id: string, input: unknown) {
  await db.batch([
    db.insert(drafts).values({ id, status: "processing" }),
    enqueue(db, { kind, ref: id, input }),
    db.delete(drafts).where(sql`${drafts.createdAt} < ${inSeconds(-86_400)}`),
  ]);
}

/** { status, result, runner } 모양의 JSON 글자 (GET /api/drafts/:id). 없으면 null */
export async function loadDraft(db: Db, id: string): Promise<string | null> {
  const d1 = db.$client;
  const [draft, runner] = await d1.batch<{ j: string }>([d1.prepare("select json_object('status', status, 'result', json(result)) as j from drafts where id = ?").bind(id), d1.prepare(RUNNER_QUERY)]);
  const found = draft.results[0]?.j;
  return found ? `{"draft":${found},"runner":${runner.results[0]?.j ?? JSON.stringify(NO_RUNNER)}}` : null;
}

/** load: 부탁한 값(?1)에 최신 자료를 붙이는 SQL */
const draftKind = (load: string, isResult: (r: Record<string, unknown>) => boolean): WorkerKind => ({
  async load(db, job) {
    // 하루가 지나 지워졌으면 할 일이 없다
    const [draft] = await db.select({ id: drafts.id }).from(drafts).where(eq(drafts.id, job.ref));
    return draft ? db.$client.prepare(load).bind(job.input).first<string>("j") : null;
  },
  apply(db, job, result) {
    if (typeof result !== "object" || result === null || !isResult(result as Record<string, unknown>)) throw new BadResult("결과의 모양이 달라요");
    return [db.update(drafts).set({ status: "done", result }).where(eq(drafts.id, job.ref))];
  },
  fail: (db, job) => [db.update(drafts).set({ status: "failed" }).where(and(eq(drafts.id, job.ref), eq(drafts.status, "processing")))],
});

/** 양식이 있을 만한 위키. 제목에 있는 것부터 */
const POLISH = `select json_set(?1, '$.pages', (select json_group_array(json_object('slug', slug, 'title', title, 'body', substr(body, 1, 8000))) from (
  select * from wiki_pages where title like '%양식%' or title like '%보고%' or summary like '%양식%' or body like '%양식%'
  order by (title like '%양식%') * 4 + (title like '%보고%') * 2 + (summary like '%양식%') desc, updated_on desc limit 8))) as j`;

/** 업무 이름의 낱말이 많이 나오는 순. 띄어쓰기가 달라도 찾는다. 같은 업무인지는 Claude가 가른다. 낱말이 하나도 없어도 자리가 남으면 넣는다 (뜻으로 이어질 수 있다) */
export const score = (...columns: string[]) =>
  `(select coalesce(sum(${columns.map((c, i) => `(instr(replace(lower(coalesce(${c}, '')), ' ', ''), lower(w.value)) > 0) * ${columns.length - i}`).join(" + ")}), 0)
    from json_each('["' || replace(replace(replace(trim(?1 ->> 'title'), '\\', ''), '"', ''), ' ', '","') || '"]') w where length(w.value) > 1)`;
/** 차일업무 후보: 칸반의 대기. 중요한 것부터, 같으면 끝날이 가까운 것부터 (lib/workLog.ts의 waitingOf와 같은 순서) */
const WORKLOG = `select json_set(?1, '$.waiting', (select json_group_array(json_object('title', title, 'start', substr(start_at, 1, 10), 'end', substr(end_at, 1, 10), 'priority', coalesce(priority, 'mid'))) from (
  select * from items where kind = 'task' and coalesce(status, 'todo') = 'todo'
  order by case priority when 'high' then 0 when 'low' then 2 else 1 end, end_at is null, end_at, created_on, id limit 30))) as j`;

const isList = Array.isArray;
export const polishJob = draftKind(POLISH, (r) => typeof r.text === "string");
export const worklogJob = draftKind(WORKLOG, (r) => isList(r.groups) && isList(r.today) && isList(r.rows) && isList(r.review) && isList(r.next));
