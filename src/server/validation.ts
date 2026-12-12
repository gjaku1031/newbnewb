import "server-only";
import { z } from "zod";
import { isRealDate } from "@/lib/date";
import { ID_PATTERN } from "@/server/ids";

/** 서버 액션은 누구나 POST로 부를 수 있어서, 들어오는 값은 전부 여기서 검증한다 */

export const Id = z.string().regex(ID_PATTERN);
export const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,127}$/);
/** 형식뿐 아니라 달력에 있는 날짜·시각인지까지 (2026-02-31은 DB에서 오류가 나므로 여기서 막는다) */
const LocalDate = z.string().refine(isRealDate, "없는 날짜예요");
const LocalDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/)
  .refine((v) => isRealDate(v.slice(0, 10)), "없는 날짜예요");
/** WebAuthn credential ID */
export const PasskeyId = z.string().min(1).max(255);
export const RevisionId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const Short = (max: number) => z.string().max(max);

export const ItemInput = z.object({
  id: Id,
  title: z.string().trim().min(1).max(255),
  kind: z.enum(["event", "task"]),
  start: LocalDateTime.optional(),
  end: LocalDateTime.optional(),
  allDay: z.boolean().optional(),
  due: LocalDate.optional(),
  priority: z.enum(["P0", "P1", "P2", "P3", "P4", "P5"]).optional(),
  status: z.enum(["todo", "doing", "waiting", "done"]).optional(),
  tags: z.array(Id).max(50),
  subItems: z
    .array(z.object({ id: Id, title: Short(500), done: z.boolean() }))
    .max(200)
    .refine((list) => new Set(list.map((s) => s.id)).size === list.length, "하위 항목 id가 겹쳐요"),
  from: Short(255).optional(),
  description: Short(20_000).optional(),
  location: Short(255).optional(),
  wikiRefs: z.array(Slug).max(50),
  waitingFor: Short(500).optional(),
  brief: Short(20_000).optional(),
  createdAt: LocalDate,
});

export const TagInput = z.object({
  id: Id,
  label: z.string().trim().min(1).max(50),
  color: z.string().regex(/^#[0-9a-fA-F]{3,8}$/),
});

export const PageContentInput = z.object({
  title: z.string().trim().min(1).max(255),
  summary: Short(1000),
  body: Short(1_000_000),
});

export const RevisionInput = z.object({
  id: RevisionId,
  slug: Slug,
  after: PageContentInput,
  message: Short(500),
});

export const CommentInput = z.object({
  id: Id,
  slug: Slug,
  anchor: z.object({ quote: Short(2000), line: z.number().int().min(0) }).nullable(),
  text: z.string().trim().min(1).max(5000),
});

export const CommentText = z.string().trim().min(1).max(5000);

export const ReviewInput = z.object({
  nextReview: LocalDate,
  intervalDays: z.number().int().min(1).max(365),
  reviewCount: z.number().int().min(0),
});

export const MemoInput = z.object({ id: Id, text: z.string().trim().min(1).max(5000) });

export const SourceTypeInput = z.enum(["manual", "guideline", "boss_answer", "peer_advice", "note"]);

/** 글자는 한 조각 4만 자(120KB)씩 */
export const SourcePart = z.number().int().min(0).max(7);
export const SourceTextPart = z.string().min(1).max(40_000);
export const SourceInput = z.object({
  id: Id,
  title: z.string().trim().min(1).max(255),
  type: SourceTypeInput,
  fileType: z.enum(["docx", "xlsx", "pptx", "hwp", "hwpx", "text"]),
  /** 문서 전체의 글자 수 (저장한 글자보다 많으면 앞부분만 온 것) */
  total: z.number().int().positive(),
  parts: z.number().int().min(1).max(8),
});

export const CautionInput = z.object({
  id: Id,
  point: z.string().trim().min(1).max(500),
  wrong: Short(1000).optional(),
  by: Short(50).optional(),
  source: z.object({
    kind: z.enum(["memo", "question", "wiki", "manual"]),
    id: z.string().max(128).optional(),
  }),
  wikiRefs: z.array(Slug).max(50),
  tags: z.array(Id).max(50),
  createdAt: LocalDate,
  review: z.object({ nextReview: LocalDate, intervalDays: z.number().int().min(1).max(365) }),
  archived: z.boolean().optional(),
});

/** 질문 기록 */
export const Feedback = z.enum(["up", "down"]).nullable();
export const MissingIndex = z.number().int().min(0).max(100);
export const AnswerText = z.string().trim().min(1).max(5000);

/** 재배치에서 수락한 항목 */
export const AcceptedIds = z.array(Id).max(200);

export const SettingsInput = z.object({
  morningTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  days: z.array(z.number().int().min(0).max(6)).max(7),
});
