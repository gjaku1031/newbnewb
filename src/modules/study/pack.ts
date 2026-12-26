import { z } from "zod";
import ko from "zod/v4/locales/ko.js";

/**
 * 화면에서 올리는 문제 파일(.json)의 모양과 검사. 쓰는 법과 예시는 docs/STUDY_FILES.md — 여기를 고치면 그 글도 고친다.
 * 화면이 올리기 전에 파일 전체를, 서버가 나눠 받은 조각을 같은 규칙으로 본다. zod가 커서 화면은 올릴 때만 불러온다.
 */

const line = (max: number) => z.string().trim().min(1).max(max);
/** 책의 번호(①)를 적으면 섞인 선택지와 어긋난다 */
const unnumbered = (max: number) => line(max).refine((t) => !/[①-⑤]/.test(t), "①~⑤ 대신 선택지의 내용을 적어야 해요 (풀 때마다 순서가 섞여요)");

export const PackFigure = z.union([
  z
    .object({ head: z.array(z.string().max(200)).min(1).max(12), rows: z.array(z.array(z.string().max(500)).max(12)).min(1).max(60), title: z.string().max(200).optional() })
    .strict()
    .refine((t) => t.rows.every((r) => r.length === t.head.length), "표의 칸 수가 머리줄과 달라요"),
  z
    .object({ svg: z.string().trim().max(60_000).regex(/^<svg\s[^>]*viewBox=[^]*<\/svg>$/, "<svg … viewBox=…>로 시작해 </svg>로 끝나야 해요"), alt: line(500) })
    .strict(),
]);

export const PackQuestion = z
  .object({
    no: z.number().int().min(1).max(9999),
    stem: line(3000),
    box: z.string().trim().max(6000).optional(),
    figures: z.array(PackFigure).max(4).optional(),
    choices: z.array(line(1000)).min(2).max(5),
    /** 1부터 */
    answer: z.number().int().min(1),
    why: z.array(unnumbered(2000)).min(1).max(12),
    choiceWhy: z.array(z.string().trim().max(1000)).optional(),
    tip: z.string().trim().max(500).optional(),
    source: z.string().trim().max(200).optional(),
  })
  .strict()
  .refine((q) => q.answer <= q.choices.length, { path: ["answer"], message: "선택지 수보다 커요" })
  .refine((q) => new Set(q.choices).size === q.choices.length, { path: ["choices"], message: "똑같은 선택지가 있어요" })
  .refine((q) => q.choices.every((c) => !/^\s*[①-⑤]/.test(c)), { path: ["choices"], message: "앞의 ①~⑤는 빼야 해요" })
  .refine((q) => !q.choiceWhy || q.choiceWhy.length === q.choices.length, { path: ["choiceWhy"], message: "선택지와 수가 같아야 해요" });

const PackLine = z.union([z.object({ title: line(200) }).strict(), z.object({ text: line(2000), questions: z.array(z.number().int().min(1).max(9999)).max(20).optional() }).strict(), z.object({ figure: PackFigure }).strict()]);
export const PackNote = z
  .object({
    lines: z.array(PackLine).min(1).max(300),
    summary: z.array(line(500)).max(40).default([]),
    quiz: z.array(z.object({ text: line(500), truth: z.boolean(), why: line(1000), about: z.string().trim().max(200).optional(), question: z.number().int().min(1).max(9999).optional() }).strict()).max(60).default([]),
  })
  .strict();

const No = z.number().int().min(1).max(99);
const title = line(100);
export const PackChapter = z.object({ no: No, title, note: PackNote.optional(), questions: z.array(PackQuestion).max(500).default([]) }).strict();
export const PackFile = z
  .object({ exam: line(40).refine((t) => t !== "사회복지사 1급", "이 이름은 쓸 수 없어요"), subjects: z.array(z.object({ no: No, title, chapters: z.array(PackChapter).min(1).max(99) }).strict()).min(1).max(50) })
  .strict();

export type PackFile = z.infer<typeof PackFile>;
export type PackQuestion = z.infer<typeof PackQuestion>;
export type PackNote = z.infer<typeof PackNote>;
export type PackFigure = z.infer<typeof PackFigure>;

const NAMES: Record<string, string> = { exam: "시험 이름", subjects: "과목", chapters: "단원", title: "제목", no: "번호", stem: "문제", box: "보기", figures: "표·그림", choices: "선택지", answer: "정답", why: "해설", choiceWhy: "선택지 설명", tip: "외우기", source: "출처", note: "노트", lines: "줄", summary: "요약", quiz: "퀴즈", questions: "문제" };

/** 틀린 곳을 사람이 찾을 수 있는 말로: "의사소통능력 1장 문제 3번, 정답: …" */
function place(data: unknown, path: PropertyKey[]) {
  const words: string[] = [];
  let at = data as Record<PropertyKey, unknown> | undefined;
  path.forEach((key, i) => {
    at = at?.[key] as typeof at;
    const list = path[i - 1];
    if (typeof key !== "number") return void (["subjects", "chapters", "questions"].includes(String(key)) && i < path.length - 1 ? 0 : words.push(`${NAMES[String(key)] ?? String(key)}`));
    if (list === "subjects") words.push(typeof at?.title === "string" ? at.title : `${key + 1}번째 과목`);
    else if (list === "chapters") words.push(`${typeof at?.no === "number" ? at.no : key + 1}장`);
    else if (list === "questions") words.push(`문제 ${typeof at?.no === "number" ? at.no : `${key + 1}번째 것`}${typeof at?.no === "number" ? "번" : ""}`);
    else words.push(`${key + 1}번째`);
  });
  return words.join(" ");
}

export type Checked = { ok: true; pack: PackFile } | { ok: false; problems: string[] };

export function checkPack(text: string): Checked {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, problems: ["JSON 파일이 아니거나 중간에 끊겼어요"] };
  }
  const read = PackFile.safeParse(data, { error: ko().localeError });
  if (!read.success) return { ok: false, problems: read.error.issues.map((i) => [place(data, i.path), i.message].filter(Boolean).join(": ")) };
  const problems: string[] = [];
  const twice = (nos: number[]) => [...new Set(nos.filter((n, i) => nos.indexOf(n) !== i))];
  for (const no of twice(read.data.subjects.map((s) => s.no))) problems.push(`과목 번호가 겹쳐요: ${no}`);
  for (const s of read.data.subjects) {
    for (const no of twice(s.chapters.map((c) => c.no))) problems.push(`${s.title}: 단원 번호가 겹쳐요: ${no}`);
    for (const c of s.chapters) for (const no of twice(c.questions.map((q) => q.no))) problems.push(`${s.title} ${c.no}장: 문제 번호가 겹쳐요: ${no}`);
  }
  return problems.length ? { ok: false, problems } : { ok: true, pack: read.data };
}
