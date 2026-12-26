import type { D1Database } from "@cloudflare/workers-types";
import { z } from "zod";
import { questionIdOf, SPAN } from "@/modules/study/exams";
import { PackFigure, PackNote, PackQuestion } from "@/modules/study/pack";
import type { Detail, Figure, Note, NoteLine, Notice } from "@/modules/study/types";
import { HttpError } from "../http";

/**
 * 화면에서 올린 시험(NCS …). 과목과 단원 → 문제 → 노트 차례로 나눠 온다(요청당 CPU 한도).
 * 같은 파일을 다시 올려도 결과가 같고, 도중에 끊기면 처음부터 다시 올리면 된다. 파일에 없는 문제와 푼 기록은 그대로 둔다.
 */

const No = z.number().int().min(1).max(99);
const Title = z.string().trim().min(1).max(100);
/** 화면에서 올린 시험의 번호. 사회복지사 1급(0번)은 여기로 고칠 수 없다 */
const ExamNo = z.number().int().min(1).max(99);
export const NewExam = z.object({ exam: z.string().trim().min(1).max(40), subjects: z.array(z.object({ no: No, title: Title, chapters: z.array(z.object({ no: No, title: Title }).strict()).min(1).max(99) }).strict()).min(1).max(50) }).strict();
export const NewQuestions = z.object({ exam: ExamNo, subject: No, chapter: No, questions: z.array(PackQuestion).min(1).max(20) }).strict();
export const NewNote = z.object({ exam: ExamNo, subject: No, chapter: No, note: PackNote }).strict();
export const OldExam = z.object({ exam: ExamNo }).strict();

export async function saveExam(db: D1Database, { exam, subjects }: z.infer<typeof NewExam>): Promise<{ exam: number }> {
  await db.prepare("insert into study_exams (no, title) select coalesce(max(no), 0) + 1, ? from study_exams where true on conflict do nothing").bind(exam).run();
  const row = await db.prepare("select no from study_exams where title = ?").bind(exam).first<{ no: number }>();
  if (!row || row.no > 99) throw new HttpError(409, "시험을 더 넣을 수 없어요");
  const id = (no: number) => row.no * SPAN + no;
  await db.batch([
    db
      .prepare("insert into study_subjects (id, period, title) select value ->> 0, 0, value ->> 1 from json_each(?) where true on conflict (id) do update set title = excluded.title")
      .bind(JSON.stringify(subjects.map((s) => [id(s.no), s.title]))),
    db
      .prepare("insert into study_chapters (subject, no, title) select value ->> 0, value ->> 1, value ->> 2 from json_each(?) where true on conflict (subject, no) do update set title = excluded.title")
      .bind(JSON.stringify(subjects.flatMap((s) => s.chapters.map((c) => [id(s.no), c.no, c.title])))),
  ]);
  return { exam: row.no };
}

const figureOf = (f: PackFigure): Figure => ("svg" in f ? { kind: "svg", ...f } : { kind: "table", ...f });

/** 단원이 있어야 넣는다 */
async function inChapter(db: D1Database, subject: number, chapter: number) {
  if (!(await db.prepare("select 1 from study_chapters where subject = ? and no = ?").bind(subject, chapter).first())) throw new HttpError(404, "없는 단원이에요");
}

export async function saveQuestions(db: D1Database, p: z.infer<typeof NewQuestions>) {
  const subject = p.exam * SPAN + p.subject;
  await inChapter(db, subject, p.chapter);
  await db.batch(
    p.questions.map((q) => {
      const detail: Detail = { why: q.why, choices: q.choiceWhy ?? q.choices.map(() => ""), tip: q.tip ?? "", cites: {} };
      const notices: Notice[] = q.source ? [{ kind: "memo", title: "출처", text: q.source }] : [];
      return db
        .prepare(
          `insert into study_questions (id, subject, chapter, freq, rate, stem, box, choices, answer, explanation, detail, notices, figures) values (?, ?, ?, 0, 0, ?, ?, ?, ?, '', ?, ?, ?)
           on conflict (id) do update set stem = excluded.stem, box = excluded.box, choices = excluded.choices, answer = excluded.answer, detail = excluded.detail, notices = excluded.notices, figures = excluded.figures`,
        )
        .bind(questionIdOf(p.exam, p.subject, p.chapter, q.no), subject, p.chapter, q.stem, q.box || null, JSON.stringify(q.choices), q.answer - 1, JSON.stringify(detail), JSON.stringify(notices), q.figures?.length ? JSON.stringify(q.figures.map(figureOf)) : null);
    }),
  );
}

/** 줄의 번호를 글에서 만든다. 노트를 고쳐 다시 올려도 그대로인 줄의 주석은 제자리에 남는다 */
function lineIds() {
  const used = new Map<string, number>();
  return (text: string) => {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
    const id = `t${hash.toString(36)}`;
    const n = (used.get(id) ?? 0) + 1;
    used.set(id, n);
    return n > 1 ? `${id}_${n}` : id;
  };
}

export async function saveNote(db: D1Database, { exam, subject: no, chapter, note }: z.infer<typeof NewNote>) {
  const subject = exam * SPAN + no;
  await inChapter(db, subject, chapter);
  const question = (n: number) => questionIdOf(exam, no, chapter, n);
  const idOf = lineIds();
  const body: Note = {
    lines: note.lines.map((l): NoteLine => {
      if ("title" in l) return { kind: "title", text: l.title };
      if ("figure" in l) return { kind: "figure", figure: figureOf(l.figure) };
      return { kind: "text", id: idOf(l.text), text: l.text, ...(l.questions?.length && { questions: l.questions.map(question) }) };
    }),
    summary: note.summary,
    quiz: note.quiz.map((q) => ({ questionId: q.question ? question(q.question) : "", about: q.about ?? "", text: q.text, truth: q.truth, why: q.why })),
    cites: {},
  };
  await db.prepare("insert into study_notes (subject, chapter, body) values (?, ?, ?) on conflict (subject, chapter) do update set body = excluded.body").bind(subject, chapter, JSON.stringify(body)).run();
}

/** 시험을 문제, 노트, 모든 사람의 푼 기록까지 지운다. 번호를 다음 시험이 물려받아도 남은 기록이 없게 */
export async function deleteExam(db: D1Database, { exam }: z.infer<typeof OldExam>) {
  const subjects = [exam * SPAN, exam * SPAN + SPAN - 1];
  await db.batch([
    ...["attempts", "states", "sessions", "memos", "adds"].map((t) => db.prepare(`delete from study_${t} where who in (?, ?)`).bind(`owner:${exam}`, `study:${exam}`)),
    ...["questions", "notes", "chapters"].map((t) => db.prepare(`delete from study_${t} where subject between ? and ?`).bind(...subjects)),
    db.prepare("delete from study_subjects where id between ? and ?").bind(...subjects),
    db.prepare("delete from study_exams where no = ?").bind(exam),
  ]);
}
