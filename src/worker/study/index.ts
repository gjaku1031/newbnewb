import { z } from "zod";
import { ROLES } from "@/lib/role";
import { examOfQuestion, examOfSubject, whoseOf } from "@/modules/study/exams";
import { ADD_MAX, DONT_KNOW } from "@/modules/study/types";
import { LINE_ID } from "@/modules/study/lastday";
import { ROUNDS } from "@/modules/study/plan";
import type { Ctx, SessionUser } from "../context";
import { HttpError, json, readJson } from "../http";
import { QuestionId } from "./ids";
import { loadLastDay, setLearned } from "./lastday";
import { finishMock, loadMock, marathonAgain, savePicks, startMock } from "./lastWeek";
import { deleteExam, NewExam, NewNote, NewQuestions, OldExam, saveExam, saveNote, saveQuestions } from "./packs";
import { deleteBook, NewBook, NewPart, OldBook, Place, readPart, saveBook, savePart, savePlace, shelf } from "./shelf";
import { addAddition, cancelPlan, editAddition, favorites, finishStep, loadNote, loadQuestions, loadSession, overview, saveAnswer, saveMemo, setFavorite, setReported, startPlan, startSession } from "./service";

/**
 * 공부 모듈의 API (/api/study/*).
 * 부르기 전에 로그인, 권한(owner 또는 study), 바꾸는 요청의 출처 확인이 끝나 있다. path는 "study/" 뒤의 글자.
 */

const Subject = z.number().int().min(1).max(9999);
const Chapter = z.number().int().min(1).max(99);
/** 어느 시험의 화면에서 부르는지. 적지 않으면 사회복지사 1급 */
const ExamNo = z.coerce.number().int().min(0).max(99);
const Scope = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("all") }),
  z.object({ kind: z.literal("subject"), subject: Subject }),
  z.object({ kind: z.literal("chapter"), subject: Subject, chapter: Chapter }),
]);
const MAX_QUESTIONS = 2000;
const Start = z.discriminatedUnion("from", [
  z.object({ from: z.literal("pick"), scope: Scope, freq: z.union([z.literal(0), z.literal(3), z.literal(4)]), first: z.enum(["new", "wrong", "mix"]), count: z.number().int().min(1).max(MAX_QUESTIONS) }),
  z.object({ from: z.literal("due") }),
  z.object({ from: z.literal("marathon") }),
  z.object({
    from: z.literal("plan"),
    step: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("review") }),
      z.object({ kind: z.literal("chapter"), subject: Subject, chapter: Chapter }),
      z.object({ kind: z.literal("mix"), round: z.number().int().min(2).max(ROUNDS), count: z.number().int().min(1).max(50) }),
    ]),
  }),
  z.object({ from: z.literal("ids"), ids: z.array(QuestionId).min(1).max(MAX_QUESTIONS) }),
]);
const SaveAnswer = z.object({
  who: z.enum(ROLES),
  id: z.uuid(),
  sessionId: z.uuid(),
  pos: z.number().int().min(0).max(MAX_QUESTIONS),
  questionId: QuestionId,
  picked: z.number().int().min(DONT_KNOW).max(9),
  unsure: z.boolean(),
  ms: z.number().int().min(0).max(86_400_000),
});
const Memo = z.object({ subject: Subject, chapter: Chapter, line: z.string().min(1).max(40), text: z.string().trim().max(2000) });
const Step = z.object({ subject: Subject, chapter: Chapter, kind: z.enum(["note", "quiz"]) });
const Learned = z.object({ line: z.string().regex(LINE_ID), on: z.boolean() });
const MockKey = z.object({ no: z.number().int().min(1).max(3), period: z.number().int().min(1).max(3) });
/** 몇 번째 문제(0부터) → 고른 선택지의 원래 번호 */
const MockPicks = MockKey.extend({ picks: z.record(z.string().regex(/^\d{1,2}$/), z.number().int().min(0).max(9).nullable()) });
const Toggle = z.object({ questionId: QuestionId, on: z.boolean() });
const Add = z
  .object({
    id: z.uuid(),
    to: z.union([z.object({ subject: Subject, chapter: Chapter }).strict(), z.object({ questionId: QuestionId }).strict()]),
    line: z.object({ id: z.string().min(1).max(40), text: z.string().min(1).max(2000) }).strict().nullable(),
    text: z.string().trim().min(1).max(ADD_MAX),
  })
  .strict();
const EditAdd = z.object({ id: z.uuid(), text: z.string().trim().max(ADD_MAX) }).strict();
/** 한 번에 받는 문제 수. 화면은 푸는 만큼 나눠 받는다 */
const Batch = z.array(QuestionId).min(1).max(20);

export async function studyApi(c: Ctx, path: string, user: SessionUser): Promise<Response> {
  const db = c.env.DB;
  const url = new URL(c.request.url);
  const exam = ExamNo.parse(url.searchParams.get("exam") ?? 0);
  /** 누구의 어느 시험 기록인지. 문제나 단원을 가리키는 요청은 그것이 속한 시험을 따른다 */
  const who = whoseOf(user.role, exam);
  const ofQuestion = (id: string) => whoseOf(user.role, examOfQuestion(id));
  const ofSubject = (subject: number) => whoseOf(user.role, examOfSubject(subject));
  const body = (max = 100_000) => readJson(c.request, max);

  // 자료를 올리고 지우는 것은 주인만
  if (/^(packs|shelf\/edit)(\/|$)/.test(path)) {
    if (user.role !== "owner") throw new HttpError(403, "쓸 수 없는 주소예요");
    return json(await editFiles(c, path, () => body(2_000_000)));
  }
  // 계획, 모의고사, 마라톤, 시험 전날 화면은 사회복지사 1급에만 있다
  if (exam && /^(plan|mocks|marathon|lastday)(\/|$)/.test(path)) throw new HttpError(404, "이 시험에는 없는 기능이에요");

  switch (`${c.request.method} ${path}`) {
    case "GET overview":
      return json(await overview(db, who));
    case "GET favorites":
      return json(await favorites(db, who));
    case "GET questions": {
      const ids = Batch.parse(url.searchParams.get("ids")?.split(","));
      return json(await loadQuestions(db, ofQuestion(ids[0]), ids));
    }
    case "GET shelf":
      return json(await shelf(db, user.role));
    case "POST shelf/place":
      return json(await savePlace(db, user.role, Place.parse(await body())));
    case "POST sessions":
      return json(await startSession(db, who, Start.parse(await body())));
    case "POST answers": {
      const answer = SaveAnswer.parse(await body());
      // 한 사람이 풀고 아직 못 보낸 답이 다른 사람의 로그인으로 온 것. 화면은 이 답을 버리지 않고 남겨 둔다
      if (answer.who !== user.role) throw new HttpError(403, "다른 사람이 푼 답이에요");
      return json(await saveAnswer(db, ofQuestion(answer.questionId), answer));
    }
    case "GET lastday":
      return json(await loadLastDay(db, who));
    case "POST lastday": {
      const { line, on } = Learned.parse(await body());
      return json(await setLearned(db, who, line, on));
    }
    case "POST plan":
      return json(await startPlan(db, who));
    case "POST plan/cancel":
      return json(await cancelPlan(db, who));
    case "POST plan/steps":
      return json(await finishStep(db, who, Step.parse(await body())));
    case "POST marathon/again":
      return json(await marathonAgain(db, who));
    case "POST mocks":
      return json(await startMock(db, who, MockKey.parse(await body())));
    case "POST mocks/picks":
      return json(await savePicks(db, who, MockPicks.parse(await body())));
    case "POST mocks/finish":
      return json(await finishMock(db, who, MockPicks.parse(await body())));
    case "POST memos": {
      const memo = Memo.parse(await body());
      return json(await saveMemo(db, ofSubject(memo.subject), memo));
    }
    case "POST adds": {
      const add = Add.parse(await body());
      return json(await addAddition(db, "questionId" in add.to ? ofQuestion(add.to.questionId) : ofSubject(add.to.subject), add));
    }
    case "POST adds/edit":
      return json(await editAddition(db, who, EditAdd.parse(await body())));
    case "POST favorites": {
      const { questionId, on } = Toggle.parse(await body());
      return json(await setFavorite(db, ofQuestion(questionId), questionId, on));
    }
    case "POST reports": {
      const { questionId, on } = Toggle.parse(await body());
      return json(await setReported(db, ofQuestion(questionId), questionId, on));
    }
  }
  const note = c.request.method === "GET" && /^notes\/(\d{1,4})-(\d{1,2})$/.exec(path);
  if (note) return json(await loadNote(db, ofSubject(Number(note[1])), Number(note[1]), Number(note[2])));
  const part = c.request.method === "GET" && /^shelf\/([0-9a-f-]{36})\/(\d{1,3})$/.exec(path);
  if (part) return json(await readPart(db, part[1], Number(part[2])));
  const mock = c.request.method === "GET" && /^mocks\/([1-3])$/.exec(path);
  if (mock) return json(await loadMock(db, who, Number(mock[1])));
  const session = c.request.method === "GET" && /^sessions\/([0-9a-f-]{36})$/.exec(path);
  if (session) return json(await loadSession(db, who, session[1]));
  throw new HttpError(404, "없는 주소예요");
}

/** 시험과 책을 올리고 지운다 */
async function editFiles(c: Ctx, path: string, body: () => Promise<unknown>) {
  const db = c.env.DB;
  switch (`${c.request.method} ${path}`) {
    case "POST packs":
      return saveExam(db, NewExam.parse(await body()));
    case "POST packs/questions":
      return saveQuestions(db, NewQuestions.parse(await body()));
    case "POST packs/note":
      return saveNote(db, NewNote.parse(await body()));
    case "POST packs/delete":
      return deleteExam(db, OldExam.parse(await body()));
    case "POST shelf/edit/part":
      return savePart(db, NewPart.parse(await body()));
    case "POST shelf/edit/book":
      return saveBook(db, NewBook.parse(await body()));
    case "POST shelf/edit/delete":
      return deleteBook(db, OldBook.parse(await body()));
  }
  throw new HttpError(404, "없는 주소예요");
}
