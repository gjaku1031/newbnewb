import { z } from "zod";
import { ROLES } from "@/lib/role";
import { ADD_MAX, DONT_KNOW } from "@/modules/study/types";
import { LINE_ID } from "@/modules/study/lastday";
import type { Ctx, SessionUser } from "../context";
import { HttpError, json, readJson } from "../http";
import { QuestionId } from "./ids";
import { loadLastDay, setLearned } from "./lastday";
import { finishMock, loadMock, marathonAgain, savePicks, startMock } from "./lastWeek";
import { addAddition, cancelPlan, editAddition, favorites, finishStep, loadNote, loadQuestions, loadSession, overview, saveAnswer, saveMemo, setFavorite, setReported, startPlan, startSession } from "./service";

/**
 * 공부 모듈의 API (/api/study/*).
 * 부르기 전에 로그인, 권한(owner 또는 study), 바꾸는 요청의 출처 확인이 끝나 있다. path는 "study/" 뒤의 글자.
 */

const Subject = z.number().int().min(1).max(8);
const Chapter = z.number().int().min(1).max(30);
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
      z.object({ kind: z.literal("mix"), round: z.number().int().min(2).max(3), count: z.number().int().min(1).max(50) }),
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
  const who = user.role;
  const body = () => readJson(c.request, 100_000);

  switch (`${c.request.method} ${path}`) {
    case "GET overview":
      return json(await overview(db, who));
    case "GET favorites":
      return json(await favorites(db, who));
    case "GET questions":
      return json(await loadQuestions(db, who, Batch.parse(new URL(c.request.url).searchParams.get("ids")?.split(","))));
    case "POST sessions":
      return json(await startSession(db, who, Start.parse(await body())));
    case "POST answers": {
      const answer = SaveAnswer.parse(await body());
      // 한 사람이 풀고 아직 못 보낸 답이 다른 사람의 로그인으로 온 것. 화면은 이 답을 버리지 않고 남겨 둔다
      if (answer.who !== who) throw new HttpError(403, "다른 사람이 푼 답이에요");
      return json(await saveAnswer(db, who, answer));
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
    case "POST memos":
      return json(await saveMemo(db, who, Memo.parse(await body())));
    case "POST adds":
      return json(await addAddition(db, who, Add.parse(await body())));
    case "POST adds/edit":
      return json(await editAddition(db, who, EditAdd.parse(await body())));
    case "POST favorites": {
      const { questionId, on } = Toggle.parse(await body());
      return json(await setFavorite(db, who, questionId, on));
    }
    case "POST reports": {
      const { questionId, on } = Toggle.parse(await body());
      return json(await setReported(db, who, questionId, on));
    }
  }
  const note = c.request.method === "GET" && /^notes\/(\d)-(\d{1,2})$/.exec(path);
  if (note) return json(await loadNote(db, who, Number(note[1]), Number(note[2])));
  const mock = c.request.method === "GET" && /^mocks\/([1-3])$/.exec(path);
  if (mock) return json(await loadMock(db, who, Number(mock[1])));
  const session = c.request.method === "GET" && /^sessions\/([0-9a-f-]{36})$/.exec(path);
  if (session) return json(await loadSession(db, who, session[1]));
  throw new HttpError(404, "없는 주소예요");
}
