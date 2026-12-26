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

const LISTS = {
  // 시작과 끝의 null('모름')도 뜻이 있어 빼지 않는다
  items: `select json_set(${object(
    {
      id: "id", title: "title", kind: "kind", allDay: "iif(all_day, json('true'), null)",
      priority: "priority", status: "status", points: "points", doneOn: "done_on", starred: "iif(starred, json('true'), null)",
      tags: list("tag_id", "item_tags where item_id = items.id"),
      subItems: list(`json_object('id', id, 'title', title, 'done', ${bool("done")})`, "item_sub_items where item_id = items.id"),
      from: "from_text", description: "description", location: "location",
      wikiRefs: list("slug", "item_wiki_refs where item_id = items.id"),
      guide: "json(guide)", createdAt: "created_on",
    },
  )}, '$.start', ${dt("start_at")}, '$.end', ${dt("end_at")}) as j from items order by created_on, id`,
  tags: rows({ id: "id", label: "label", color: "color" }, "tags order by sort, id"),
  pages: rows(
    {
      slug: "slug", title: "title", category: "category", summary: "summary", body: "body",
      sourceIds: list("source_id", "wiki_page_sources where slug = wiki_pages.slug"),
      links: list("to_slug", "wiki_links where from_slug = wiki_pages.slug"),
      starred: "iif(starred, json('true'), null)", updatedAt: "updated_on", createdAt: "created_on",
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
  // anchor는 null(문서 전체에 단 주석)도 뜻이 있어 빼지 않는다
  comments: `select json_set(${object({ id: "id", slug: "slug", text: "text", at: dt("at"), status: "status" })}, '$.anchor', json(coalesce(anchor, 'null'))) as j
    from wiki_comments order by at`,
  memos: rows({ id: "id", text: "text", createdAt: dt("at"), status: "status", result: "json(result)" }, "memos order by at desc, created_at desc"),
  notes: rows({ id: "id", text: "text", at: "created_on", claude: "iif(claude, json('true'), null)", by: "by_role", quote: "quote" }, "notes order by sort, id"),
  // 고르지 않은 것은 모두, 지난 것은 최근 100개까지
  // object()는 안쪽의 null까지 지운다. 제안의 null은 '날짜 모름'이라 따로 넣는다
  alerts: `select json_set(${object({
    id: "id", state: "state", seen: "iif(seen, json('true'), null)", quote: "quote", by: "by_role", room: "room", saidAt: dt("said_at"), itemId: "item_id", slug: "slug",
  })}, '$.proposal', json(proposal)) as j
    from alerts where state = 'new' or id in (select id from alerts order by said_at desc limit 100) order by said_at desc, id desc`,
  rooms: rows(
    {
      id: "id", name: "name", detail: "detail", registered: "iif(registered, json('true'), null)", readDaily: "iif(read_daily, json('true'), null)",
      missing: "iif(missing, json('true'), null)", fresh: "iif(fresh, json('true'), null)",
    },
    "rooms order by name, id",
  ),
  reports: rows(
    {
      id: "id", text: "text", at: dt("at"),
      rooms: `(select json_group_array(json_patch('{}', json_object('id', room_id, 'name', room_name, 'error', error,
        'state', iif(state = 'sending' and updated_at < strftime('%Y-%m-%d %H:%M:%f', 'now', '-180 seconds'), 'unknown', state))) order by sort) from report_sends where report_id = reports.id)`,
    },
    "reports order by at desc, created_at desc limit 50",
  ),
};

/** 한 줄이거나 없는 것 (없으면 null) */
const ONES = {
  runner: RUNNER_QUERY,
  settings: rows({ readTime: "morning_time" }, "user_settings where id = 1"),
  kakao: `select json_patch('{}', json_object('syncedAt', ${dt("synced_at")}, 'readAt', ${dt("read_at")}, 'readCount', read_count, 'readError', read_error,
    'reading', ${bool("exists(select 1 from jobs where kind = 'newb.kakao' and status in ('queued', 'running'))")})) as j from kakao_state where id = 1`,
};

export const DEFAULT_SETTINGS: WorkspaceSnapshot["settings"] = { readTime: "08:00" };

export const WORKSPACE_QUERIES = [...Object.values(LISTS), ...Object.values(ONES)];
const listNames = Object.keys(LISTS) as (keyof typeof LISTS)[];
const oneNames = Object.keys(ONES) as (keyof typeof ONES)[];

/** WorkspaceSnapshot 모양의 JSON 글자 */
export async function loadWorkspace(d1: D1Database): Promise<string> {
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
    wiki: `{"pages":${lists.pages},"sources":${lists.sources},"comments":${lists.comments}}`,
    memos: lists.memos,
    notes: lists.notes,
    alerts: lists.alerts,
    rooms: lists.rooms,
    reports: lists.reports,
    kakao: one.kakao ?? '{"reading":false}',
    runner: one.runner ?? JSON.stringify(NO_RUNNER),
    settings: one.settings ?? JSON.stringify(DEFAULT_SETTINGS),
  };
  return `{${Object.entries(parts).map(([k, v]) => `"${k}":${v}`).join(",")}}`;
}

const WORK = `select json_group_array(id) as j from (
  select id from memos where status = 'processing' union all
  select id from sources where wiki_status = 'processing' union all
  select kind from jobs where kind = 'newb.kakao' and status in ('queued', 'running'))`;

/** 처리 중인 일의 id 목록 (GET /api/work) — 화면이 1.5초마다 묻고, 달라졌을 때만 작업공간을 다시 받는다 */
export const loadWork = async (d1: D1Database) => (await d1.prepare(WORK).first<string>("j"))!;
