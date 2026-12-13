import type { D1Database } from "@cloudflare/workers-types";
import type { WorkspaceSnapshot } from "@/lib/workspace";
import { seoulNow } from "@/lib/today";
import { NO_RUNNER, RUNNER_QUERY } from "../jobs/queue";

/**
 * 작업공간 스냅샷 (GET /api/workspace) — 화면 전체가 쓰는 데이터를 한 번에.
 *
 * 무료 플랜은 요청당 CPU가 10ms라, 줄마다 JSON을 풀고 다시 묶는 일을 Worker에서 하지 않는다.
 * SQLite가 줄 하나를 화면 모양의 JSON 글자로 만들어 주면 Worker는 이어 붙이기만 한다 (D1의 처리 시간은 Worker CPU가 아니다).
 * 목록 전체가 아니라 줄마다 만드는 것은 D1의 값 하나가 2MB를 넘을 수 없어서다.
 *
 * 모든 문장을 한 batch로 읽어 왕복이 한 번이고, 모든 표가 같은 순간의 값이다.
 * 변경 이력의 전문은 크기가 계속 늘어 여기에 넣지 않는다 (loadHistory).
 * 사람 이름·내부 메모·자료 제공자·원본 글자는 여기서 고르지 않는다 (서버 전용).
 */

/** "YYYY-MM-DD HH:mm:ss" → "YYYY-MM-DDTHH:mm" */
const dt = (col: string) => `replace(substr(${col}, 1, 16), ' ', 'T')`;
const bool = (cond: string) => `iif(${cond}, json('true'), json('false'))`;
const list = (value: string, from: string) => `(select json_group_array(${value} order by sort) from ${from})`;

/** { 이름: SQL식 } → JSON 객체. null인 칸은 빠진다 (화면 타입은 선택 값을 없는 칸으로 다룬다) */
const object = (fields: Record<string, string>) =>
  `json_patch('{}', json_object(${Object.entries(fields).map(([k, v]) => `'${k}', ${v}`).join(", ")}))`;

const rows = (fields: Record<string, string>, from: string) => `select ${object(fields)} as j from ${from}`;

const REVISION = { id: "id", slug: "slug", version: "version", at: dt("at"), status: "status", message: "message", conflicts: "json(conflicts)" };

const LISTS = {
  items: rows(
    {
      id: "id", title: "title", kind: "kind", start: dt("start_at"), end: dt("end_at"), allDay: "iif(all_day, json('true'), null)",
      due: "due", priority: "priority", status: "status",
      tags: list("tag_id", "item_tags where item_id = items.id"),
      subItems: list(`json_object('id', id, 'title', title, 'done', ${bool("done")})`, "item_sub_items where item_id = items.id"),
      from: "from_text", description: "description", location: "location",
      wikiRefs: list("slug", "item_wiki_refs where item_id = items.id"),
      waitingFor: "waiting_for", brief: "brief", createdAt: "created_on",
    },
    "items order by created_on, id",
  ),
  tags: rows({ id: "id", label: "label", color: "color" }, "tags order by sort, id"),
  pages: rows(
    {
      slug: "slug", title: "title", category: "category", summary: "summary", body: "body",
      sourceIds: list("source_id", "wiki_page_sources where slug = wiki_pages.slug"),
      links: list("to_slug", "wiki_links where from_slug = wiki_pages.slug"),
      updatedAt: "updated_on", createdAt: "created_on",
      review: "json_object('nextReview', next_review, 'intervalDays', interval_days, 'reviewCount', review_count)",
      issues: "iif(json_array_length(issues) > 0, json(issues), null)",
      historyAt: "(select max(updated_at) from wiki_revisions r where r.slug = wiki_pages.slug)",
    },
    "wiki_pages order by created_on, slug",
  ),
  sources: rows(
    {
      id: "id", title: "title", type: "type", fileType: "file_type", addedAt: "added_on", hasText: bool("exists(select 1 from source_texts t where t.source_id = sources.id)"),
      wiki: "iif(wiki_status is null, null, json_patch(json_object('status', wiki_status), coalesce(wiki_result, '{}')))",
    },
    "sources order by added_on, created_at",
  ),
  revisions: rows(
    {
      ...REVISION, after: "json_object('title', after ->> 'title')",
    },
    `wiki_revisions where status in ('reviewing', 'pending')
      or id in (select a.value ->> 'revisionId' from memos, json_each(memos.result, '$.actions') a)
    order by slug, version`,
  ),
  // anchor는 null(문서 전체에 단 주석)도 뜻이 있어 빼지 않는다
  comments: `select json_set(${object({ id: "id", slug: "slug", text: "text", at: dt("at"), status: "status", revisionId: "revision_id", note: "note" })}, '$.anchor', json(coalesce(anchor, 'null'))) as j
    from wiki_comments order by at`,
  memos: rows({ id: "id", text: "text", createdAt: dt("at"), status: "status", result: "json(result)" }, "memos order by at desc, created_at desc"),
  questions: rows(
    {
      id: "id", askedAt: dt("asked_at"), question: "question", verdict: "verdict", confidence: "confidence", rationale: "rationale", answer: "answer",
      citations: "json(citations)", missing: "json(missing)", status: "status", itemId: "item_id", feedback: "feedback", modelId: "model_id",
    },
    "questions order by asked_at desc",
  ),
  cautions: rows(
    {
      id: "id", point: "point", wrong: "wrong", by: "by_role",
      source: "json_object('kind', source_kind, 'id', nullif(source_id, ''))",
      wikiRefs: list("slug", "caution_wiki where caution_id = cautions.id"),
      tags: list("tag_id", "caution_tags where caution_id = cautions.id"),
      createdAt: "created_on", review: "json_object('nextReview', next_review, 'intervalDays', interval_days)",
      archived: "iif(archived, json('true'), null)",
    },
    "cautions order by created_on desc, created_at desc",
  ),
};

/** 한 줄이거나 없는 것 (없으면 null) */
const ONES = {
  morning: "select payload as j from briefings where kind = 'morning' order by date desc limit 1",
  evening: "select payload as j from briefings where kind = 'evening' order by date desc limit 1",
  reschedule: rows({ id: "id", createdAt: dt("at"), summary: "summary", items: "json(items)", appliedAt: dt("applied_at") }, "reschedule_proposals order by at desc limit 1"),
  runner: RUNNER_QUERY,
  settings: rows({ morningTime: "morning_time", days: "json(days)" }, "user_settings where id = 1"),
  mcp: `select json_object('connections', count(distinct t.grant_id), 'lastUsedAt', max(t.last_used_at)) as j
    from oauth_tokens t join oauth_clients c on c.id = t.client_id where t.expires_at > strftime('%Y-%m-%d %H:%M:%f', 'now')`,
};

export const DEFAULT_SETTINGS: WorkspaceSnapshot["settings"] = { morningTime: "08:00", days: [1, 2, 3, 4, 5] };

export const WORKSPACE_QUERIES = [...Object.values(LISTS), ...Object.values(ONES)];
const listNames = Object.keys(LISTS) as (keyof typeof LISTS)[];
const oneNames = Object.keys(ONES) as (keyof typeof ONES)[];

/** WorkspaceSnapshot 모양의 JSON 글자 */
export async function loadWorkspace(d1: D1Database, claude: boolean): Promise<string> {
  const version = Date.now();
  const results = await d1.batch<{ j: string }>(WORKSPACE_QUERIES.map((q) => d1.prepare(q)));
  const lists = {} as Record<keyof typeof LISTS, string>;
  listNames.forEach((name, i) => (lists[name] = `[${results[i].results.map((r) => r.j).join(",")}]`));
  const one = {} as Record<keyof typeof ONES, string | undefined>;
  oneNames.forEach((name, i) => (one[name] = results[listNames.length + i].results[0]?.j));

  const parts: Record<keyof WorkspaceSnapshot, string> = {
    version: String(version),
    now: JSON.stringify(seoulNow()),
    items: lists.items,
    tags: lists.tags,
    wiki: `{"pages":${lists.pages},"sources":${lists.sources},"revisions":${lists.revisions},"comments":${lists.comments}}`,
    memos: lists.memos,
    questions: lists.questions,
    cautions: lists.cautions,
    briefing: `{"morning":${one.morning ?? null},"evening":${one.evening ?? null}}`,
    reschedule: one.reschedule ?? "null",
    claude: String(claude),
    runner: one.runner ?? JSON.stringify(NO_RUNNER),
    mcp: one.mcp!,
    settings: one.settings ?? JSON.stringify(DEFAULT_SETTINGS),
  };
  return `{${Object.entries(parts).map(([k, v]) => `"${k}":${v}`).join(",")}}`;
}

const HISTORY = rows(
  { ...REVISION, author: "author", before: "json(before)", after: "json(after)", commentIds: "json(comment_ids)", edits: "json(edits)" },
  "wiki_revisions where slug = ? order by version",
);

/** 문서 하나의 변경 이력 전문 (GET /api/wiki/<slug>/revisions) — Revision[] 모양의 JSON 글자 */
export async function loadHistory(d1: D1Database, slug: string): Promise<string> {
  const { results } = await d1.prepare(HISTORY).bind(slug).all<{ j: string }>();
  return `[${results.map((r) => r.j).join(",")}]`;
}

const WORK = `select json_group_array(id) as j from (
  select id from wiki_revisions where status = 'reviewing' union all
  select id from memos where status = 'processing' union all
  select id from sources where wiki_status = 'processing')`;

/** 처리 중인 일의 id 목록 (GET /api/work) — 화면이 1.5초마다 묻고, 달라졌을 때만 작업공간을 다시 받는다 */
export const loadWork = async (d1: D1Database) => (await d1.prepare(WORK).first<string>("j"))!;
