import { readGuide } from "@/lib/guide";
import { z } from "zod";
import { isRealDate } from "@/lib/date";
import { DAY_END, DAY_START, LOG_STATES, STEP } from "@/lib/workLog";
import { ID_PATTERN } from "@/worker/ids";

/** 서버 액션은 누구나 POST로 부를 수 있어서, 들어오는 값은 전부 여기서 검증한다 */

export const Id = z.string().regex(ID_PATTERN);
export const Flag = z.boolean();
export const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,127}$/);
/** 형식뿐 아니라 달력에 있는 날짜·시각인지까지 (2026-02-31은 DB에서 오류가 나므로 여기서 막는다) */
export const LocalDate = z.string().refine(isRealDate, "없는 날짜예요");
const LocalDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/)
  .refine((v) => isRealDate(v.slice(0, 10)), "없는 날짜예요");
/** WebAuthn credential ID */
export const PasskeyId = z.string().min(1).max(255);
const Short = (max: number) => z.string().max(max);

const GuideFiles = z.array(z.object({ name: Short(255), size: z.number().int().min(0), sourceId: Id.optional(), from: Short(300) })).max(30);
const Rev = z.string().regex(/^[0-9a-f]{16}$/);
const OldLines = z.array(z.object({ text: Short(100_000), from: z.object({ kind: z.enum(["wiki", "task", "me"]), label: Short(300), id: Short(128).optional() }) })).max(50);
/** 예전 모양으로 온 것(저장된 것을 그대로 돌려보낼 때)은 지금 모양으로 바꿔 넣는다 */
export const GuideInput = z.union([
  z.object({ text: Short(100_000), page: z.object({ slug: Slug, title: Short(255), rev: Rev.optional() }).optional(), fresh: z.array(z.number().int().min(0)).max(5_000).optional(), recorded: z.literal(true).optional(), files: GuideFiles }),
  z.object({ do: OldLines, dont: OldLines, ref: OldLines, files: GuideFiles }).transform(readGuide),
]);

const ItemFields = z.object({
  id: Id,
  title: z.string().trim().min(1).max(255),
  kind: z.enum(["event", "task"]),
  // 칸이 빠진 것은 거절한다. '모름'은 null로 분명히 보낸다
  start: LocalDateTime.nullable(),
  end: LocalDateTime.nullable(),
  allDay: z.boolean().optional(),
  priority: z.enum(["high", "mid", "low"]).optional(),
  status: z.enum(["todo", "doing", "review", "done"]).optional(),
  points: z.literal([1, 2, 3, 5, 8]).optional(),
  starred: z.boolean().optional(),
  tags: z.array(Id).max(50),
  subItems: z
    .array(z.object({ id: Id, title: Short(500), done: z.boolean() }))
    .max(200)
    .refine((list) => new Set(list.map((s) => s.id)).size === list.length, "하위 항목 id가 겹쳐요"),
  from: Short(255).optional(),
  description: Short(20_000).optional(),
  location: Short(255).optional(),
  wikiRefs: z.array(Slug).max(50),
  guide: GuideInput.optional(),
  createdAt: LocalDate,
});
const onlyDay = (v: string | null, time: string) => v && `${v.slice(0, 10)}T${time}`;
export const ItemInput = ItemFields.refine((i) => i.kind === "task" || i.start !== null, "일정은 날짜가 있어야 해요")
  // 업무는 날짜만 쓴다. 중요도와 상태가 빠졌으면 기본값으로
  .transform((i) => (i.kind === "task" ? { ...i, start: onlyDay(i.start, "00:00"), end: onlyDay(i.end, "23:59"), allDay: true, priority: i.priority ?? ("mid" as const), status: i.status ?? ("todo" as const) } : { ...i, priority: undefined, status: undefined, points: undefined }))
  .refine((i) => !i.start || !i.end || i.start <= i.end, "시작날이 끝날보다 늦어요");

export const TagInput = z.object({
  id: Id,
  label: z.string().trim().min(1).max(50),
  color: z.string().regex(/^#[0-9a-fA-F]{3,8}$/),
});

export const CommentInput = z.object({
  id: Id,
  slug: Slug,
  anchor: z.object({ quote: Short(2000), line: z.number().int().min(0) }).nullable(),
  text: z.string().trim().min(1).max(5000),
});

export const CommentText = z.string().trim().min(1).max(5000);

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
  /** 업무에 붙인 문서처럼 위키로 정리하지 않을 때 */
  keepOnly: z.boolean().default(false),
});

export const SettingsInput = z.object({
  readTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});

/* ───────── 노트 · 카톡 ───────── */
export const NoteInput = z.object({ id: Id, text: z.string().trim().min(1).max(200), at: LocalDate, claude: z.literal(true).optional(), by: Short(50).optional(), quote: Short(1000).optional() });
export const Ids = z.array(Id).max(500);
/** Beeper의 방 번호 ("!…:beeper.local") */
export const RoomId = z.string().min(1).max(255);
export const RoomSet = z.object({ registered: z.boolean(), readDaily: z.boolean() });
/** 앞뒤 빈칸만 떼고 글자 그대로 */
export const ReportInput = z.object({ id: Id, text: z.string().trim().min(1).max(4000), roomIds: z.array(RoomId).min(1).max(20) });

/* ───────── 업무일지 ───────── */
const LogMinute = z.number().int().min(DAY_START).max(DAY_END).multipleOf(STEP);
const LogFields = z.object({ start: LogMinute, end: LogMinute, text: z.string().trim().min(1).max(2000), state: z.enum(LOG_STATES) });
export const LogEntryInput = LogFields.extend({ id: Id }).refine((e) => e.start < e.end, "끝 시각이 시작 시각보다 늦어야 해요");
export const LogWriter = z.string().trim().max(50);
export const LogSendInput = z.object({
  id: Id,
  day: LocalDate,
  text: z.string().trim().min(1).max(10_000),
  // 한글 파일은 zip이라 늘 PK로 시작한다. 글자 하나하나를 보지 않는 것은 요청당 CPU 한도 때문
  file: z.object({ name: z.string().regex(/^\d{6} 일일업무일지\.hwpx$/), content: z.string().startsWith("UEsD").max(1_000_000) }),
});

/** Claude에게 부탁 (src/lib/draftTypes.ts) */
export const DraftInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("newb.polish"), id: Id, input: z.object({ text: z.string().trim().min(1).max(4000) }) }),
  z.object({ kind: z.literal("newb.worklog"), id: Id, input: z.object({ day: LocalDate, entries: z.array(LogFields).min(1).max(90) }) }),
]);

/** 업무 가이드의 채팅에서 확정한 초안 (src/lib/wikiDraft.ts) */
export const WikiDraftInput = z.object({
  id: Id,
  slug: Slug.nullable(),
  rev: Rev.optional(),
  title: z.string().trim().min(1).max(255),
  category: z.string().trim().min(1).max(64),
  summary: z.string().max(1000),
  body: z.string().trim().min(1).max(100_000),
  comments: z.array(z.object({ id: Id, text: z.string().max(10_000) }).strict()).max(90).optional(),
});
