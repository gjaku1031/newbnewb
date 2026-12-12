import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { MissingItem, QuestionRecord, RescheduleItem, SourceWikiResult, SourceWikiStatus, WikiPage } from "@/lib/types";
import type { Conflict, EditNote, PageContent, WikiComment } from "@/lib/wikiTypes";
import type { MemoResult, MemoStatus } from "@/lib/memoTypes";
import type { Role } from "@/lib/role";
import { NOW } from "./time";

/*
 * D1(SQLite) 스키마 — 예전 MySQL 스키마(src/server/db/schema.ts)와 표·칸 이름이 같다.
 *
 * 날짜·시간 규칙 (SQLite에는 날짜 형이 없어 모두 글자로 저장, 모양은 MySQL에서 읽던 값과 같다)
 * - 화면 시간은 한국 시간 벽시계 값 "YYYY-MM-DD HH:mm:ss"
 * - 날짜는 "YYYY-MM-DD"
 * - created_at / updated_at 같은 기록용 시각만 UTC "YYYY-MM-DD HH:mm:ss.SSS" (NOW)
 * 글자 수 제한은 DB가 막지 않으므로 입력 검증(validation.ts)이 맡는다.
 */

const createdAt = () => text("created_at").notNull().default(NOW);
const updatedAt = () =>
  text("updated_at")
    .notNull()
    .default(NOW)
    .$onUpdate(() => NOW);

/* ───────── 항목 (일정 + 할 일) ───────── */

export const tags = sqliteTable("tags", {
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  color: text("color").notNull(),
  sort: integer("sort").notNull().default(0),
});

export const items = sqliteTable(
  "items",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    kind: text("kind").$type<"event" | "task">().notNull(),
    startAt: text("start_at"),
    endAt: text("end_at"),
    allDay: integer("all_day", { mode: "boolean" }).notNull().default(false),
    due: text("due"),
    priority: text("priority"),
    status: text("status"),
    fromText: text("from_text"),
    description: text("description"),
    location: text("location"),
    waitingFor: text("waiting_for"),
    brief: text("brief"),
    createdOn: text("created_on").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("items_start_idx").on(t.startAt), index("items_due_idx").on(t.due)],
);

export const itemSubItems = sqliteTable(
  "item_sub_items",
  {
    itemId: text("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    title: text("title").notNull(),
    done: integer("done", { mode: "boolean" }).notNull().default(false),
    sort: integer("sort").notNull(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.id] })],
);

export const itemTags = sqliteTable(
  "item_tags",
  {
    itemId: text("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    tagId: text("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
    sort: integer("sort").notNull(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.tagId] })],
);

export const itemWikiRefs = sqliteTable(
  "item_wiki_refs",
  {
    itemId: text("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    slug: text("slug")
      .notNull()
      .references(() => wikiPages.slug, { onDelete: "cascade" }),
    sort: integer("sort").notNull(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.slug] })],
);

/* ───────── 원본 문서 · 위키 ───────── */

/** 원본 문서. 파일은 Object Storage, DB에는 메타데이터만 */
export const sources = sqliteTable("sources", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  type: text("type").notNull(),
  fileType: text("file_type").notNull(),
  addedOn: text("added_on").notNull(),
  // 원본 파일을 보관하던 때의 칸. 지금은 글자만 저장해서 비어 있다
  objectKey: text("object_key").unique(),
  contentType: text("content_type"),
  /** 저장한 글자의 바이트 수 */
  sizeBytes: integer("size_bytes"),
  sha256: text("sha256"),
  /** 서버 전용: 자료를 준 사람 (화면에는 보내지 않음) */
  author: text("author"),
  /** 위키로 정리: waiting(아직 안 함) → processing → done | failed (예전 원본·목데이터는 null) */
  wikiStatus: text("wiki_status").$type<SourceWikiStatus>(),
  wikiResult: text("wiki_result", { mode: "json" }).$type<SourceWikiResult>(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * 브라우저가 원본에서 뽑은 글자 (docx·xlsx·pptx·hwp·hwpx·텍스트). part 순서로 이으면 전체다.
 * - sources와 나눈 까닭: 함께 두면 목록·상태만 읽어도 SQLite가 글자까지 지나가야 해서 느려진다
 * - 여러 조각인 까닭: 큰 글자를 한 요청으로 받으면 CPU 10ms에 가까워진다
 * - sources보다 먼저 들어오므로 FK가 없다. 짝이 없는 조각은 addSource가 하루 뒤에 지운다
 */
export const sourceTexts = sqliteTable(
  "source_texts",
  {
    sourceId: text("source_id").notNull(),
    part: integer("part").notNull(),
    text: text("text").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.sourceId, t.part] })],
);

export const wikiPages = sqliteTable("wiki_pages", {
  slug: text("slug").primaryKey(),
  title: text("title").notNull(),
  category: text("category").notNull(),
  summary: text("summary").notNull(),
  body: text("body").notNull(),
  createdOn: text("created_on").notNull(),
  updatedOn: text("updated_on").notNull(),
  nextReview: text("next_review").notNull(),
  intervalDays: integer("interval_days").notNull(),
  reviewCount: integer("review_count").notNull().default(0),
  issues: text("issues", { mode: "json" }).$type<NonNullable<WikiPage["issues"]>>(),
  /** 서버 전용: 인용 출처 같은 내부 메모 (화면에는 보내지 않음) */
  internalNotes: text("internal_notes", { mode: "json" }).$type<string[]>(),
  updatedAt: updatedAt(),
});

export const wikiPageSources = sqliteTable(
  "wiki_page_sources",
  {
    slug: text("slug")
      .notNull()
      .references(() => wikiPages.slug, { onDelete: "cascade" }),
    sourceId: text("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    sort: integer("sort").notNull(),
  },
  (t) => [primaryKey({ columns: [t.slug, t.sourceId] })],
);

/** 페이지 간 연결 (대상 페이지는 아직 없을 수도 있어 FK 없음) */
export const wikiLinks = sqliteTable(
  "wiki_links",
  {
    fromSlug: text("from_slug")
      .notNull()
      .references(() => wikiPages.slug, { onDelete: "cascade" }),
    toSlug: text("to_slug").notNull(),
    sort: integer("sort").notNull(),
  },
  (t) => [primaryKey({ columns: [t.fromSlug, t.toSlug] })],
);

/** 위키 변경 요청 = 커밋 하나 */
export const wikiRevisions = sqliteTable(
  "wiki_revisions",
  {
    id: text("id").primaryKey(),
    slug: text("slug")
      .notNull()
      .references(() => wikiPages.slug, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    at: text("at").notNull(),
    author: text("author").$type<"me" | "claude">().notNull(),
    status: text("status").$type<"reviewing" | "pending" | "applied" | "cancelled">().notNull(),
    message: text("message").notNull(),
    before: text("before", { mode: "json" }).$type<PageContent>().notNull(),
    after: text("after", { mode: "json" }).$type<PageContent>().notNull(),
    conflicts: text("conflicts", { mode: "json" }).$type<Conflict[]>().notNull(),
    commentIds: text("comment_ids", { mode: "json" }).$type<string[]>(),
    edits: text("edits", { mode: "json" }).$type<EditNote[]>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("wiki_revisions_slug_version").on(t.slug, t.version), index("wiki_revisions_status_idx").on(t.status)],
);

export const wikiComments = sqliteTable("wiki_comments", {
  id: text("id").primaryKey(),
  slug: text("slug")
    .notNull()
    .references(() => wikiPages.slug, { onDelete: "cascade" }),
  anchor: text("anchor", { mode: "json" }).$type<WikiComment["anchor"]>(),
  text: text("text").notNull(),
  at: text("at").notNull(),
  status: text("status").$type<WikiComment["status"]>().notNull(),
  revisionId: text("revision_id").references(() => wikiRevisions.id, { onDelete: "set null" }),
  note: text("note"),
});

/* ───────── 주의할 점 (실수·지적 노트) ───────── */

export const cautions = sqliteTable("cautions", {
  id: text("id").primaryKey(),
  /** 주의할 점 한 줄 (맞는 방법 중심) */
  point: text("point").notNull(),
  /** 무엇이 문제였는지 */
  wrong: text("wrong"),
  /** 지적한 사람의 직책만 (이름은 남기지 않음) */
  byRole: text("by_role"),
  sourceKind: text("source_kind").$type<"memo" | "question" | "wiki" | "manual">().notNull(),
  sourceId: text("source_id"),
  createdOn: text("created_on").notNull(),
  nextReview: text("next_review").notNull(),
  intervalDays: integer("interval_days").notNull(),
  /** 충분히 익혀서 더는 알려주지 않음 */
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const cautionWiki = sqliteTable(
  "caution_wiki",
  {
    cautionId: text("caution_id")
      .notNull()
      .references(() => cautions.id, { onDelete: "cascade" }),
    slug: text("slug")
      .notNull()
      .references(() => wikiPages.slug, { onDelete: "cascade" }),
    sort: integer("sort").notNull(),
  },
  (t) => [primaryKey({ columns: [t.cautionId, t.slug] })],
);

export const cautionTags = sqliteTable(
  "caution_tags",
  {
    cautionId: text("caution_id")
      .notNull()
      .references(() => cautions.id, { onDelete: "cascade" }),
    tagId: text("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
    sort: integer("sort").notNull(),
  },
  (t) => [primaryKey({ columns: [t.cautionId, t.tagId] })],
);

/* ───────── 메모 · 질문 · 재배치 · 브리핑 ───────── */

export const memos = sqliteTable("memos", {
  id: text("id").primaryKey(),
  text: text("text").notNull(),
  at: text("at").notNull(),
  status: text("status").$type<MemoStatus>().notNull(),
  result: text("result", { mode: "json" }).$type<MemoResult>(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const questions = sqliteTable("questions", {
  id: text("id").primaryKey(),
  askedAt: text("asked_at").notNull(),
  question: text("question").notNull(),
  verdict: text("verdict").$type<QuestionRecord["verdict"]>().notNull(),
  confidence: real("confidence").notNull(),
  rationale: text("rationale").notNull(),
  answer: text("answer"),
  citations: text("citations", { mode: "json" }).$type<QuestionRecord["citations"]>().notNull(),
  missing: text("missing", { mode: "json" }).$type<MissingItem[]>().notNull(),
  status: text("status").$type<QuestionRecord["status"]>().notNull(),
  itemId: text("item_id").references(() => items.id, { onDelete: "set null" }),
  feedback: text("feedback").$type<"up" | "down">(),
  modelId: text("model_id").notNull(),
});

export const rescheduleProposals = sqliteTable("reschedule_proposals", {
  id: text("id").primaryKey(),
  at: text("at").notNull(),
  summary: text("summary").notNull(),
  items: text("items", { mode: "json" }).$type<RescheduleItem[]>().notNull(),
  appliedAt: text("applied_at"),
});

/** 아침·저녁 브리핑 (하루 한 번 생성, 내용은 JSON) */
export const briefings = sqliteTable(
  "briefings",
  {
    kind: text("kind").$type<"morning" | "evening">().notNull(),
    date: text("date").notNull(),
    generatedAt: text("generated_at").notNull(),
    payload: text("payload", { mode: "json" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.date] })],
);

/** 서버 전용: 사람 (화면에는 직책만, 이름은 Claude 답변용) */
export const people = sqliteTable("people", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  role: text("role").notNull(),
});

/* ───────── 로그인 (Passkey, 1인용) ───────── */
/* 만료 시각 비교는 모두 DB 시각(NOW)으로 */

/** 등록한 Passkey. id는 WebAuthn credential ID(base64url) */
export const passkeys = sqliteTable("passkeys", {
  id: text("id").primaryKey(),
  /** COSE 공개키 (base64url) */
  publicKey: text("public_key").notNull(),
  counter: integer("counter").notNull().default(0),
  transports: text("transports", { mode: "json" }).$type<string[]>(),
  deviceType: text("device_type").notNull(),
  backedUp: integer("backed_up", { mode: "boolean" }).notNull(),
  /** 등록한 기기 이름 (User-Agent로 추정: iPhone, Mac …) */
  name: text("name").notNull(),
  /** 이 Passkey로 로그인한 사람이 쓸 수 있는 범위 (src/worker/roles.ts). 등록할 때 정해지고 바뀌지 않는다 */
  role: text("role").$type<Role>().notNull().default("owner"),
  createdAt: createdAt(),
  lastUsedAt: text("last_used_at"),
});

/** 로그인 세션. 쿠키에는 원래 값, DB에는 SHA-256만 */
export const authSessions = sqliteTable(
  "auth_sessions",
  {
    idHash: text("id_hash").primaryKey(),
    /** 이 세션을 만든 Passkey — 지우면 그 Passkey로 연 세션도 같이 끝난다 */
    passkeyId: text("passkey_id")
      .notNull()
      .references(() => passkeys.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    expiresAt: text("expires_at").notNull(),
  },
  (t) => [index("auth_sessions_expires").on(t.expiresAt)],
);

/** 등록·로그인 도전값 (한 번 쓰면 지움) */
export const authChallenges = sqliteTable(
  "auth_challenges",
  {
    id: text("id").primaryKey(),
    challenge: text("challenge").notNull(),
    purpose: text("purpose").$type<"register" | "login">().notNull(),
    expiresAt: text("expires_at").notNull(),
  },
  (t) => [index("auth_challenges_expires").on(t.expiresAt)],
);

/** 첫 Passkey(또는 로그인할 수 없을 때 새 Passkey) 등록용 1회 초대. 서버에서 CLI로만 만든다 */
export const authInvites = sqliteTable("auth_invites", {
  tokenHash: text("token_hash").primaryKey(),
  createdAt: createdAt(),
  expiresAt: text("expires_at").notNull(),
  usedAt: text("used_at"),
  /** 이 초대를 차지한 등록 시도 — 같은 batch 안에서 "내가 차지했을 때만" Passkey를 넣는 데 쓴다 */
  claim: text("claim"),
  /** 이 초대로 만든 Passkey가 갖는 권한 */
  role: text("role").$type<Role>().notNull().default("owner"),
});

/* ───────── 설정·예약 작업 ───────── */

/** 1인용 설정 (id = 1 한 줄) */
export const userSettings = sqliteTable("user_settings", {
  id: integer("id").primaryKey(),
  /** 아침 브리핑을 만들 시각 (한국 시간 HH:mm) */
  morningTime: text("morning_time").notNull().default("08:00"),
  /** 브리핑을 만들 요일 (0=일 … 6=토) */
  days: text("days", { mode: "json" }).$type<number[]>().notNull(),
  updatedAt: updatedAt(),
});

/** 예약 작업을 하루 한 번만 돌리기 위한 기록 — (작업, 날짜)를 먼저 넣은 쪽만 실행 */
export const scheduledRuns = sqliteTable(
  "scheduled_runs",
  {
    job: text("job").notNull(),
    runDate: text("run_date").notNull(),
    startedAt: createdAt(),
    finishedAt: text("finished_at"),
    error: text("error"),
  },
  (t) => [primaryKey({ columns: [t.job, t.runDate] })],
);

/* ───────── Claude Desktop 연결 (MCP + OAuth) ───────── */
/* 코드·토큰은 원래 값이 아니라 SHA-256만 저장한다 */

/** 동적 등록한 OAuth 클라이언트 (Claude) */
export const oauthClients = sqliteTable("oauth_clients", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  redirectUris: text("redirect_uris", { mode: "json" }).$type<string[]>().notNull(),
  createdAt: createdAt(),
});

/** 승인 코드 (5분, 한 번) */
export const oauthCodes = sqliteTable("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  clientId: text("client_id")
    .notNull()
    .references(() => oauthClients.id, { onDelete: "cascade" }),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  scope: text("scope"),
  resource: text("resource"),
  expiresAt: text("expires_at").notNull(),
});

/** 접근·갱신 토큰. grantId = 한 번의 승인에서 나온 토큰 묶음 (갱신·연결 끊기 단위) */
export const oauthTokens = sqliteTable(
  "oauth_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    kind: text("kind").$type<"access" | "refresh">().notNull(),
    grantId: text("grant_id").notNull(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    scope: text("scope"),
    resource: text("resource"),
    expiresAt: text("expires_at").notNull(),
    lastUsedAt: text("last_used_at"),
    createdAt: createdAt(),
  },
  (t) => [index("oauth_tokens_grant").on(t.grantId), index("oauth_tokens_expires").on(t.expiresAt)],
);
