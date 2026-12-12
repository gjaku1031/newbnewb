import { and, eq, sql } from "drizzle-orm";
import { fmt } from "@/lib/date";
import type { MemoPlan } from "@/lib/memoProcessor";
import type { MemoAction } from "@/lib/memoTypes";
import { nextReviewIn } from "@/lib/review";
import { seoulNow, seoulToday } from "@/lib/today";
import { dtIn } from "@/server/db/convert";
import { newId } from "@/server/ids";
import { statement, type Db } from "../db/client";
import { guard, isGuardFailure } from "../db/guard";
import { cautions, cautionWiki, items, itemTags, memos, tags, wikiPages, wikiRevisions } from "../db/schema";
import { cancelJob, enqueue } from "../jobs/queue";
import { BadResult, type Statement, type WorkerKind } from "../jobs/types";

/**
 * 빠른 메모 — 저장하면 Claude 작업(newb.memo)으로 맡기고, 결과가 오면 항목·주의할 점·위키 변경을 한 번에 만든다.
 */
const KIND = "newb.memo";

export async function addMemo(db: Db, memo: { id: string; text: string }) {
  await db.batch([db.insert(memos).values({ id: memo.id, text: memo.text, at: dtIn(seoulNow())!, status: "processing" }), enqueue(db, { kind: KIND, ref: memo.id })]);
}

/** 실패한 메모를 다시 맡긴다. 맡겼으면 true */
export async function retryMemo(db: Db, id: string): Promise<boolean> {
  try {
    await db.batch([
      guard(db, sql`exists(select 1 from ${memos} where id = ${id} and status = 'failed')`),
      db.update(memos).set({ status: "processing" }).where(eq(memos.id, id)),
      enqueue(db, { kind: KIND, ref: id }),
    ]);
    return true;
  } catch (error) {
    if (isGuardFailure(error)) return false;
    throw error;
  }
}

export async function deleteMemo(db: Db, id: string) {
  await db.batch([db.delete(memos).where(eq(memos.id, id)), cancelJob(db, KIND, id)]);
}

/** 위키 목록까지 SQLite가 JSON으로 만든다 (Worker CPU를 쓰지 않게) */
const LOAD = `select json_object('text', text, 'date', substr(at, 1, 10),
    'pages', (select json_group_array(json_object('slug', slug, 'title', title, 'summary', summary)) from wiki_pages)) as j
  from memos where id = ? and status = 'processing'`;

export const memoJob: WorkerKind = {
  once: true,
  load: (db, job) => db.$client.prepare(LOAD).bind(job.ref).first<string>("j"),
  async apply(db, job, result) {
    const plan = asPlan(result);
    const { actions, writes } = await applyPlan(db, plan, job.ref);
    return [
      guard(db, sql`exists(select 1 from ${memos} where id = ${job.ref} and status = 'processing')`),
      ...writes,
      db.update(memos).set({ status: "done", result: { cleaned: plan.cleaned, actions } }).where(eq(memos.id, job.ref)),
    ];
  },
  fail: (db, job) => [db.update(memos).set({ status: "failed" }).where(and(eq(memos.id, job.ref), eq(memos.status, "processing")))],
};

const LISTS = ["events", "tasks", "asks", "wiki", "cautions"] as const;
/** 목록마다 이만큼까지 (실행기도 같은 수로 자른다) */
const MAX_LIST = 20;

/** 값 하나하나는 실행기가 확인했다 (src/runner/kinds/newb-memo.ts) */
function asPlan(v: unknown): MemoPlan {
  const p = v as MemoPlan | null;
  if (typeof p?.cleaned !== "string" || !LISTS.every((k) => Array.isArray(p[k]) && p[k].length <= MAX_LIST)) throw new BadResult("메모 정리 결과의 모양이 달라요");
  return p;
}

const day = (d: string) => fmt(d, "M/d (EEE)");
const HEADING = "## 메모에서 추가";
/** 변경 한 줄에 before·after가 함께 들어가 값 하나의 한도(2MB)를 넘지 않게 */
const MAX_BODY_BYTES = 800_000;

type NewItem = { id: string; title: string; kind: "event" | "task"; start?: string; end?: string; allDay?: boolean; due?: string; status?: string; from?: string; location?: string; waitingFor?: string };

/** 새로 만들기만 하므로 표마다 한 문장으로 넣는다 (항목 하나씩 저장하면 문장이 100개를 넘을 수 있다) */
async function applyPlan(db: Db, plan: MemoPlan, memoId: string): Promise<{ actions: MemoAction[]; writes: Statement[] }> {
  const today = seoulToday();
  const actions: MemoAction[] = [];
  const writes: Statement[] = [];

  if (plan.cautions.length) {
    const rows = plan.cautions.map((c) => ({ id: newId("c"), point: c.point, by: c.by, slug: c.wikiSlug }));
    for (const c of rows) actions.push({ kind: "add_caution", label: `주의할 점 추가 · ${c.point}`, href: `/wiki/cautions#${c.id}` });
    const list = JSON.stringify(rows);
    const { nextReview, intervalDays } = nextReviewIn(0);
    writes.push(
      statement(db, sql`insert into ${cautions} (id, point, by_role, source_kind, source_id, created_on, next_review, interval_days)
        select value ->> 'id', value ->> 'point', value ->> 'by', 'memo', ${memoId}, ${today}, ${nextReview}, ${intervalDays} from json_each(${list})`),
      statement(db, sql`insert into ${cautionWiki} (caution_id, slug, sort)
        select j.value ->> 'id', p.slug, 0 from json_each(${list}) j join ${wikiPages} p on p.slug = j.value ->> 'slug'`),
    );
  }

  const made: NewItem[] = [];
  for (const e of plan.events) {
    const item: NewItem = { id: newId("i"), title: e.title, kind: "event", start: dtIn(`${e.date}T${e.time ?? "00:00"}`)!, end: dtIn(`${e.date}T${e.time ? anHourLater(e.time) : "23:59"}`)!, allDay: !e.time, from: e.from, location: e.location };
    made.push(item);
    actions.push({ kind: "create_event", label: `일정 추가 · ${day(e.date)}${e.time ? ` ${e.time}` : ""} ${e.title}${e.location ? ` · ${e.location}` : ""}`, href: `/items/${item.id}` });
  }
  const addTask = (t: Omit<NewItem, "id" | "kind" | "status">) => {
    const item: NewItem = { ...t, id: newId("i"), kind: "task", status: t.waitingFor ? "waiting" : "todo" };
    made.push(item);
    return `/items/${item.id}`;
  };
  for (const t of plan.tasks) {
    const href = addTask(t);
    actions.push({ kind: "create_task", label: `할 일 추가 · ${t.title} (마감 ${day(t.due)})`, href });
    if (t.waitingFor) actions.push({ kind: "ask", label: `알아올 것 · ${t.waitingFor}`, href });
  }
  // 할 일에 붙지 않은 알아올 것 → 확인용 할 일로
  for (const a of plan.asks) actions.push({ kind: "ask", label: `알아올 것 · ${a}`, href: addTask({ title: `확인: ${a}`, due: today, waitingFor: a, from: "메모" }) });
  if (made.length) {
    const list = JSON.stringify(made);
    writes.push(
      statement(db, sql`insert into ${items} (id, title, kind, start_at, end_at, all_day, due, priority, status, from_text, location, waiting_for, created_on)
        select value ->> 'id', value ->> 'title', value ->> 'kind', value ->> 'start', value ->> 'end', coalesce(value ->> 'allDay', 0), value ->> 'due',
          iif(value ->> 'kind' = 'task', 'P2', null), value ->> 'status', value ->> 'from', value ->> 'location', value ->> 'waitingFor', ${today} from json_each(${list})`),
      // 회의 태그가 지워졌으면 붙이지 않는다
      statement(db, sql`insert into ${itemTags} (item_id, tag_id, sort)
        select j.value ->> 'id', t.id, 0 from json_each(${list}) j join ${tags} t on t.id = 'meeting' where j.value ->> 'kind' = 'event'`),
    );
  }

  if (plan.wiki.length) {
    // 같은 문서에 넣을 줄은 변경 하나로 모은다 (따로 만들면 뒤의 것이 앞의 것 때문에 반영되지 않는다)
    const lines = new Map<string, string[]>();
    for (const w of plan.wiki) lines.set(w.slug, [...(lines.get(w.slug) ?? []), `- ${w.line}`]);
    const { results: pages } = await db.$client
      .prepare("select slug, title, length(cast(body as blob)) < ? as fits from wiki_pages where slug in (select value from json_each(?))")
      .bind(MAX_BODY_BYTES, JSON.stringify([...lines.keys()]))
      .all<{ slug: string; title: string; fits: number }>();
    const rows = pages.filter((p) => p.fits).map((p) => ({ id: newId(`${p.slug.slice(0, 96)}-r`), slug: p.slug, text: lines.get(p.slug)!.join("\n") }));
    for (const p of pages) {
      const row = rows.find((r) => r.slug === p.slug);
      actions.push({ kind: "update_wiki", label: row ? `위키 갱신 · ${p.title}` : `위키에 넣지 못함(문서가 너무 길어요) · ${p.title}`, href: `/wiki/${p.slug}`, revisionId: row?.id });
    }
    // 모순 검토가 아직 없어 바로 '확인 대기'로 둔다 — 사용자가 보고 반영한다. 본문은 넣는 순간의 것을 DB 안에서 읽는다
    if (rows.length)
      writes.push(
        statement(db, sql`insert into ${wikiRevisions} (id, slug, version, at, author, status, message, before, after, conflicts)
          select j.value ->> 'id', p.slug, (select coalesce(max(version), 0) + 1 from ${wikiRevisions} where slug = p.slug), ${dtIn(seoulNow())}, 'claude', 'pending', '메모 내용 반영',
            json_object('title', p.title, 'summary', p.summary, 'body', p.body),
            json_object('title', p.title, 'summary', p.summary, 'body',
              p.body || iif(instr(p.body, ${HEADING}) > 0, char(10), char(10, 10) || ${HEADING} || char(10)) || (j.value ->> 'text')),
            '[]'
          from json_each(${JSON.stringify(rows)}) j join ${wikiPages} p on p.slug = j.value ->> 'slug'`),
      );
  }
  return { actions, writes };
}

function anHourLater(time: string) {
  const [h, m] = time.split(":");
  return h === "23" ? "23:59" : `${String(Number(h) + 1).padStart(2, "0")}:${m}`;
}
