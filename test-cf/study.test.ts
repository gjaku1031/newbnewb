import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { D1Database } from "@cloudflare/workers-types";
import { DONT_KNOW, type Answer, type Session } from "@/modules/study/types";
import { bookLines, daysLeft, level, placeAdds, renumber, score, weakest } from "@/modules/study/logic";
import { guess, next } from "@/modules/study/nav";
import { koreaDate, nextReview, shuffle } from "@/worker/study/review";
import * as study from "@/worker/study/service";
import { testDb } from "./d1";

/** 공부 모듈 — 고르기, 채점, 복습, 같은 답이 두 번 올 때. 문제는 모두 지어낸 것이다 (책 내용은 저장소에 두지 않는다) */

let d1: D1Database;
let close: () => Promise<void>;
beforeAll(async () => ({ d1, close } = await testDb()));
afterAll(() => close());

const ME = "study";
const NOW = new Date("2026-12-14T03:00:00Z"); // 한국 낮 12시
const later = (days: number) => new Date(NOW.getTime() + days * 86_400_000);

/** 1영역 1장 4문제(빈도 4,4,3,0), 1영역 2장 1문제(4), 2영역 1장 1문제(0). 정답은 모두 원래 3번(2) */
const QUESTIONS = [
  ["24-01-01", 1, 1, 4],
  ["24-01-02", 1, 1, 4],
  ["24-01-03", 1, 1, 3],
  ["24-01-04", 1, 1, 0],
  ["24-01-05", 1, 2, 4],
  ["24-02-01", 2, 1, 0],
] as const;

beforeEach(async () => {
  const tables = ["plans", "steps", "attempts", "states", "sessions", "memos", "adds", "notes", "questions", "chapters", "subjects"];
  await d1.batch([
    ...tables.map((t) => d1.prepare(`delete from study_${t}`)),
    d1.prepare("insert into study_subjects values (1, 1, '첫 과목'), (2, 1, '둘째 과목')"),
    d1.prepare("insert into study_chapters values (1, 1, '첫 장'), (1, 2, '둘째 장'), (2, 1, '첫 장')"),
    ...QUESTIONS.map(([id, subject, chapter, freq]) =>
      d1
        .prepare("insert into study_questions (id, subject, chapter, freq, rate, stem, choices, answer, explanation) values (?, ?, ?, ?, 50, ?, ?, 2, '풀이')")
        .bind(id, subject, chapter, freq, `${id}번 문제`, JSON.stringify(["가", "나", "다", "라", "마"])),
    ),
  ]);
});

const pick = (over: object = {}) => study.startSession(d1, ME, { from: "pick", scope: { kind: "all" }, freq: 0, first: "mix", count: 100, ...over } as never, NOW);
const answer = (s: Session, pos: number, over: Partial<Answer> = {}): Answer => ({ who: "study", id: crypto.randomUUID(), sessionId: s.id, pos, questionId: s.ids[pos], picked: 2, unsure: false, ms: 1000, ...over });
const save = (a: Answer, now = NOW) => study.saveAnswer(d1, ME, a, now);
const state = (id: string) => d1.prepare("select tries, last_ok ok, stage, due from study_states where who = ? and question_id = ?").bind(ME, id).first();
const solveOne = async (id: string, over: Partial<Answer> = {}, now = NOW) => save(answer(await study.startSession(d1, ME, { from: "ids", ids: [id] }, now), 0, over), now);

describe("섞기와 복습 날짜", () => {
  it("선택지를 빠짐없이 섞고 정답은 지난번과 다른 자리에 둔다", () => {
    for (let last = 0; last < 5; last++)
      for (let i = 0; i < 200; i++) {
        const order = shuffle(5, 2, last);
        expect([...order].sort()).toEqual([0, 1, 2, 3, 4]);
        expect(order.indexOf(2)).not.toBe(last);
      }
  });

  it("날짜는 한국 시각으로 바뀐다", () => {
    expect(koreaDate(new Date("2026-12-14T14:59:00Z"))).toBe("2026-12-14");
    expect(koreaDate(new Date("2026-12-14T15:00:00Z"))).toBe("2026-12-15");
  });

  it("틀리면 1일 뒤, 그날 맞히면 3일, 7일 뒤, 또 맞히면 끝. 날이 되기 전에 맞힌 것은 그대로", () => {
    const first = nextReview({ stage: null, due: null }, false, false, NOW);
    expect(first).toEqual({ stage: 0, due: "2026-12-15" });
    expect(nextReview(first, true, false, NOW)).toEqual(first);
    const second = nextReview(first, true, false, later(1));
    expect(second).toEqual({ stage: 1, due: "2026-12-18" });
    const third = nextReview(second, true, false, later(4));
    expect(third).toEqual({ stage: 2, due: "2026-12-25" });
    expect(nextReview(third, true, false, later(11))).toEqual({ stage: null, due: null });
    expect(nextReview(third, true, true, later(11))).toEqual({ stage: 0, due: "2026-12-26" });
  });
});

describe("고르기", () => {
  it("범위와 출제 빈도, 문제 수를 지킨다", async () => {
    expect((await pick()).ids).toHaveLength(6);
    expect((await pick({ count: 2 })).ids).toHaveLength(2);
    expect((await pick({ scope: { kind: "subject", subject: 1 }, freq: 4 })).ids.sort()).toEqual(["24-01-01", "24-01-02", "24-01-05"]);
    expect((await pick({ scope: { kind: "chapter", subject: 1, chapter: 1 }, freq: 3 })).ids.sort()).toEqual(["24-01-01", "24-01-02", "24-01-03"]);
    await expect(pick({ scope: { kind: "subject", subject: 2 }, freq: 3 })).rejects.toMatchObject({ status: 404 });
  });

  it("안 푼 문제를 앞에 내고, 틀린 문제만 고를 수 있다", async () => {
    await solveOne("24-01-01", { picked: 0 });
    await solveOne("24-01-02");
    expect((await pick({ first: "new" })).ids.slice(4).sort()).toEqual(["24-01-01", "24-01-02"]);
    expect((await pick({ first: "wrong" })).ids).toEqual(["24-01-01"]);
  });

  it("같은 문제를 다시 낼 때 정답 자리가 바뀐다", async () => {
    let last = 2;
    for (let i = 0; i < 12; i++) {
      const s = await study.startSession(d1, ME, { from: "ids", ids: ["24-01-01"] }, NOW);
      const at = s.orders[0].indexOf(2);
      expect(at).not.toBe(last);
      await save(answer(s, 0));
      last = at;
    }
  });

  it("복습할 날이 된 문제만 낸다", async () => {
    await solveOne("24-01-01", { picked: 0 });
    await expect(study.startSession(d1, ME, { from: "due" }, NOW)).rejects.toMatchObject({ status: 404 });
    expect((await study.startSession(d1, ME, { from: "due" }, later(1))).ids).toEqual(["24-01-01"]);
  });
});

describe("채점", () => {
  it("푼 만큼 쌓이고, 이어서 풀 수 있다", async () => {
    const s = await study.startSession(d1, ME, { from: "ids", ids: ["24-01-03", "24-01-01"] }, NOW);
    expect(s.ids).toEqual(["24-01-03", "24-01-01"]);
    expect(await save(answer(s, 0, { picked: 4 }))).toEqual({ ok: false });
    expect((await study.overview(d1, ME, NOW)).current).toEqual({ id: s.id, pos: 1, size: 2 });
    expect(await study.loadSession(d1, ME, s.id)).toEqual({ ...s, results: [{ id: "24-01-03", ok: false, unsure: false }] });
    expect(await save(answer(s, 1))).toEqual({ ok: true });
    expect((await study.overview(d1, ME, NOW)).current).toBeNull();
  });

  it("'모르겠어요'는 맞지도 틀리지도 않은 '모름'으로 남고, 내일 다시 나온다", async () => {
    const s = await study.startSession(d1, ME, { from: "ids", ids: ["24-01-01", "24-01-02"] }, NOW);
    const a = answer(s, 0, { picked: DONT_KNOW });
    expect(await save(a)).toEqual({ ok: false });
    expect(await save(a)).toEqual({ ok: false }); // 인터넷이 끊겨 다시 보낸 것
    await save(answer(s, 1, { picked: 0 }));
    expect((await study.loadSession(d1, ME, s.id)).results).toEqual([
      { id: "24-01-01", ok: false, unsure: false, unknown: true },
      { id: "24-01-02", ok: false, unsure: false },
    ]);
    expect(await state("24-01-01")).toEqual({ tries: 1, ok: 0, stage: 0, due: "2026-12-15" });
    expect((await study.overview(d1, ME, later(1))).chapters[0]).toMatchObject({ seen: 2, right: 0, wrong: [2, 2, 2] });
    expect((await study.startSession(d1, ME, { from: "due" }, later(1))).ids.sort()).toEqual(["24-01-01", "24-01-02"]);

    // 즐겨찾기는 마지막에 푼 것을 따른다
    for (const id of s.ids) await study.setFavorite(d1, ME, id, true);
    const marks = async () => Object.fromEntries((await study.favorites(d1, ME)).map((f) => [f.id, [f.wrong, f.unknown]]));
    expect(await marks()).toEqual({ "24-01-01": [true, true], "24-01-02": [true, false] });
    await new Promise((r) => setTimeout(r, 5));
    await solveOne("24-01-01", { picked: 0 });
    await solveOne("24-01-02");
    expect(await marks()).toEqual({ "24-01-01": [true, false], "24-01-02": [false, false] });
  });

  it("같은 답이 여러 번, 동시에 와도 한 번만 남는다", async () => {
    const s = await study.startSession(d1, ME, { from: "ids", ids: ["24-01-01", "24-01-02"] }, NOW);
    const a = answer(s, 0, { picked: 1 });
    await Promise.allSettled(Array.from({ length: 5 }, () => save(a)));
    expect(await save(a)).toEqual({ ok: false });
    expect(await state("24-01-01")).toEqual({ tries: 1, ok: 0, stage: 0, due: "2026-12-15" });
    expect((await study.loadSession(d1, ME, s.id)).results).toHaveLength(1);
  });

  it("순서를 건너뛰거나 이미 푼 자리, 묶음에 없는 문제, 남의 묶음은 받지 않는다", async () => {
    const s = await study.startSession(d1, ME, { from: "ids", ids: ["24-01-01", "24-01-02"] }, NOW);
    await expect(save(answer(s, 1))).rejects.toMatchObject({ status: 409 });
    await expect(save(answer(s, 0, { questionId: "24-01-05" }))).rejects.toMatchObject({ status: 409 });
    await expect(study.saveAnswer(d1, "owner", answer(s, 0), NOW)).rejects.toMatchObject({ status: 409 });
    await save(answer(s, 0));
    await expect(save(answer(s, 0, { picked: 0 }))).rejects.toMatchObject({ status: 409 });
    expect(await state("24-01-01")).toMatchObject({ tries: 1, ok: 1 });
  });

  it("정답을 본 뒤 '헷갈려요'를 켜고 끄면 복습 날짜도 따라간다. 다음 문제로 넘어간 뒤에는 그대로", async () => {
    const s = await study.startSession(d1, ME, { from: "ids", ids: ["24-01-01", "24-01-02"] }, NOW);
    const a = answer(s, 0);
    await save(a);
    expect(await state("24-01-01")).toMatchObject({ due: null });
    await save({ ...a, unsure: true });
    expect(await state("24-01-01")).toMatchObject({ tries: 1, stage: 0, due: "2026-12-15" });
    expect((await study.loadSession(d1, ME, s.id)).results).toEqual([{ id: "24-01-01", ok: true, unsure: true }]);
    await save({ ...a, unsure: false });
    expect(await state("24-01-01")).toMatchObject({ stage: null, due: null });
    await save(answer(s, 1));
    await save({ ...a, unsure: true });
    expect(await state("24-01-01")).toMatchObject({ due: null });
  });
});

describe("화면 이동", () => {
  const solve = "solve-a";

  it("들어온 곳 위에 쌓고, 아래 메뉴끼리는 쌓지 않는다", () => {
    expect(next(["home", "notes", "note-1-1"], solve)).toEqual(["home", "notes", "note-1-1", solve]);
    expect(next(["home", "notes"], "saved")).toEqual(["home", "saved"]);
    expect(next(["home", "notes", "note-1-1"], "saved")).toEqual(["home", "saved"]);
    expect(next(["home", "saved"], "home")).toEqual(["home"]);
    expect(next(["home", "notes", "note-1-1"], "notes")).toEqual(["home", "notes"]);
    expect(next(["home", "progress", "chapter-1-1"], "note-1-1")).toEqual(["home", "progress", "chapter-1-1", "note-1-1"]);
  });

  it("다 풀고 본 결과, 다시 풀기, 다른 노트로 옮기기는 들어온 곳을 바꾸지 않는다", () => {
    expect(next(["home", "saved", solve], "result-a")).toEqual(["home", "saved", "result-a"]);
    expect(next(["home", "saved", "result-a"], "solve-b")).toEqual(["home", "saved", "solve-b"]);
    expect(next(["home", "notes", "note-1-1"], "note-1-2")).toEqual(["home", "notes", "note-1-2"]);
  });

  it("바로 연 화면은 윗단계에서 들어온 것으로 친다. 모르는 주소는 홈", () => {
    expect(guess("")).toEqual(["home"]);
    expect(guess("saved")).toEqual(["home", "saved"]);
    expect(guess("note-1-2")).toEqual(["home", "notes", "note-1-2"]);
    expect(guess("chapter-1-2")).toEqual(["home", "progress", "chapter-1-2"]);
    expect(guess(solve)).toEqual(["home", solve]);
    expect(guess("solve")).toEqual(["home"]);
  });
});

describe("한눈에 보기", () => {
  it("이어서 풀 묶음은 하나라도 푼 것만. 노트에서 본 한 문제나 새로 끝낸 묶음이 밀어내지 않고, 7일이 지나면 묻지 않는다", async () => {
    const current = async (now = NOW) => (await study.overview(d1, ME, now)).current;
    const s = await pick();
    expect(await current()).toBeNull();
    await save(answer(s, 0));
    const mine = { id: s.id, pos: 1, size: 6 };
    expect(await current()).toEqual(mine);
    await study.startSession(d1, ME, { from: "ids", ids: ["24-01-01"] }, NOW);
    expect(await current()).toEqual(mine);
    await solveOne("24-01-02");
    expect(await current()).toEqual(mine);
    await d1.prepare("update study_sessions set created_at = '2026-12-01 00:00:00.000'").run();
    expect(await current(new Date("2026-12-08T00:00:00Z"))).toEqual(mine);
    expect(await current(new Date("2026-12-09T00:00:00Z"))).toBeNull();
  });

  it("단원마다 문제 수·틀린 수·마지막에 맞힌 수를 센다. 다른 사람의 기록은 섞이지 않는다", async () => {
    await solveOne("24-01-01", { picked: 0 });
    await solveOne("24-01-03");
    await solveOne("24-01-03", { picked: 0 });
    const { chapters, due } = await study.overview(d1, ME, later(1));
    expect(chapters[0]).toEqual({ subject: 1, no: 1, title: "첫 장", total: [4, 3, 2], wrong: [2, 2, 1], seen: 2, right: 0, hasNote: false, left: 0, before: 0, skipped: 0, noteDone: false, quizDone: false });
    expect(due).toBe(2);
    const owner = await study.overview(d1, "owner", later(1));
    expect(owner.due).toBe(0);
    expect(owner.chapters[0]).toMatchObject({ wrong: [0, 0, 0], seen: 0 });
  });
});

describe("문제·즐겨찾기·표시", () => {
  it("보낸 순서대로 주고, 별과 '이상해요'를 켜고 끈다", async () => {
    await study.setFavorite(d1, ME, "24-01-02", true);
    await study.setReported(d1, ME, "24-01-02", true);
    const [a, b] = await study.loadQuestions(d1, ME, ["24-01-02", "24-01-01"]);
    expect(a).toEqual({
      id: "24-01-02", subject: 1, chapter: 1, stem: "24-01-02번 문제", box: null, figures: null, choices: ["가", "나", "다", "라", "마"], answer: 2, explanation: "풀이",
      detail: null, notices: [], adds: [], freq: 4, rate: 50, favorite: true, reported: true,
    });
    expect(b).toMatchObject({ id: "24-01-01", favorite: false, reported: false });
    await solveOne("24-01-02", { picked: 0 });
    expect(await study.favorites(d1, ME)).toEqual([{ id: "24-01-02", subject: 1, chapter: 1, stem: "24-01-02번 문제", freq: 4, wrong: true, unknown: false }]);
    await study.setFavorite(d1, ME, "24-01-02", false);
    expect(await study.favorites(d1, ME)).toEqual([]);
    // 별만 단 문제는 푼 것으로 세지 않는다
    await study.setFavorite(d1, ME, "24-02-01", true);
    expect((await study.overview(d1, ME, NOW)).chapters[2]).toMatchObject({ seen: 0, right: 0 });
    await expect(study.setFavorite(d1, ME, "99-01-01", true)).rejects.toMatchObject({ status: 404 });
  });
});

describe("정리 노트", () => {
  it("노트를 열고 줄에 주석을 달고 지운다", async () => {
    const note = { lines: [{ kind: "title", text: "제목" }, { kind: "text", id: "l1", text: "내용" }], summary: ["요약"], quiz: [], cites: {} };
    await d1.prepare("insert into study_notes values (1, 1, ?)").bind(JSON.stringify(note)).run();
    expect((await study.overview(d1, ME, NOW)).chapters.map((c) => c.hasNote)).toEqual([true, false, false]);
    const memo = (line: string, text: string) => study.saveMemo(d1, ME, { subject: 1, chapter: 1, line, text });
    await memo("l1", "처음");
    await memo("l1", "고침");
    expect(await study.loadNote(d1, ME, 1, 1)).toEqual({ title: "첫 과목 1장 첫 장", note, memos: { l1: "고침" }, adds: [] });
    expect((await study.loadNote(d1, "owner", 1, 1)).memos).toEqual({});
    await expect(memo("없는 줄", "글")).rejects.toMatchObject({ status: 404 });
    await memo("l1", "");
    expect((await study.loadNote(d1, ME, 1, 1)).memos).toEqual({});
    await expect(study.loadNote(d1, ME, 1, 2)).rejects.toMatchObject({ status: 404 });
  });
});

describe("내가 더한 설명", () => {
  const lines = (...texts: string[]) => texts.map((text, i) => ({ kind: "text", id: `l${i + 1}`, text }));
  const putNote = (...texts: string[]) =>
    d1.prepare("insert into study_notes values (1, 1, ?) on conflict (subject, chapter) do update set body = excluded.body").bind(JSON.stringify({ lines: lines(...texts), summary: [], quiz: [], cites: {} })).run();
  const to = { subject: 1, chapter: 1 };
  const add = (over: object = {}, who = ME) => study.addAddition(d1, who, { id: crypto.randomUUID(), to, line: { id: "l2", text: "둘째 줄" }, text: "쉬운 설명", ...over } as never);
  /** 화면에 나올 자리 */
  const places = async () => {
    const { note, adds } = await study.loadNote(d1, ME, 1, 1);
    const { at, rest } = placeAdds(adds, note.lines.filter((l) => l.kind === "text"));
    return { ...Object.fromEntries(Object.entries(at).map(([id, list]) => [id, list.map((a) => a.text)])), rest: rest.map((a) => a.text) };
  };

  it("원본은 그대로 두고 줄에 잇는다. 같은 것을 다시 보내도 하나고, 고치고 지울 수 있다", async () => {
    await putNote("첫째 줄", "둘째 줄");
    const before = await d1.prepare("select body from study_notes").first("body");
    const id = crypto.randomUUID();
    await add({ id });
    await add({ id });
    await add({ line: null, text: "끝에 둘 설명" });
    expect(await places()).toEqual({ l2: ["쉬운 설명"], rest: ["끝에 둘 설명"] });
    expect((await study.loadNote(d1, "owner", 1, 1)).adds).toEqual([]);
    for (const text of ["남이 고침", ""]) await study.editAddition(d1, "owner", { id, text }).catch(() => {});
    expect(await places()).toMatchObject({ l2: ["쉬운 설명"] });
    await study.editAddition(d1, ME, { id, text: "고침" });
    expect(await places()).toMatchObject({ l2: ["고침"] });
    await study.editAddition(d1, ME, { id, text: "" });
    expect(await places()).toEqual({ rest: ["끝에 둘 설명"] });
    await expect(study.editAddition(d1, ME, { id, text: "또" })).rejects.toMatchObject({ status: 404 });
    expect(await d1.prepare("select body from study_notes").first("body")).toBe(before);
  });

  it("노트를 다시 넣어 번호가 밀려도 제 줄을 따라가고, 줄이 바뀌었으면 다른 줄에 붙지 않고 맨 끝에 남는다", async () => {
    await putNote("첫째 줄", "둘째 줄");
    await add();
    await putNote("첫째 줄", "새로 끼운 줄", "둘째 ==줄==[[c1]]");
    expect(await places()).toEqual({ l3: ["쉬운 설명"], rest: [] });
    await putNote("첫째 줄", "전혀 다른 줄");
    expect(await places()).toEqual({ rest: ["쉬운 설명"] });
  });

  it("그사이 줄이 바뀌었거나, 없는 노트나 문제이거나, 너무 많으면 넣지 않는다", async () => {
    await putNote("첫째 줄", "둘째 줄");
    for (const over of [{ line: { id: "l2", text: "예전 글" } }, { line: { id: "l9", text: "둘째 줄" } }, { to: { subject: 1, chapter: 2 }, line: null }, { to: { questionId: "99-01-01" }, line: null }, { to: { questionId: "24-01-01" }, line: { id: "0", text: "나" } }])
      await expect(add(over), JSON.stringify(over)).rejects.toMatchObject({ status: 409 });
    for (let i = 0; i < 50; i++) await add();
    await expect(add()).rejects.toMatchObject({ status: 409 });
  });

  it("해설은 선택지에 잇고, 푼 기록과 정답은 그대로다", async () => {
    await solveOne("24-01-01");
    const kept = await state("24-01-01");
    await add({ to: { questionId: "24-01-01" }, line: { id: "1", text: "나" }, text: "나가 틀린 까닭" });
    await add({ to: { questionId: "24-01-01" }, line: null, text: "해설 끝" });
    const [q, other] = await study.loadQuestions(d1, ME, ["24-01-01", "24-01-02"]);
    expect(q.adds.map(({ line, lineText, text }) => [line, lineText, text])).toEqual([["1", "나", "나가 틀린 까닭"], [null, null, "해설 끝"]]);
    expect([q.answer, other.adds]).toEqual([2, []]);
    expect(await state("24-01-01")).toEqual(kept);
  });
});

describe("화면의 계산", () => {
  const chapter = (no: number, seen: number, right: number, total = 20, subject = 1) => ({ subject, no, title: `${no}장`, total: [total, 0, 0] as [number, number, number], wrong: [0, 0, 0] as [number, number, number], seen, right, hasNote: false, left: 0, before: 0, skipped: 0, noteDone: false, quizDone: false });

  it("책의 ①~⑤를 섞인 자리로 바꾸고, 선택지 풀이는 그 순서로 늘어놓는다", () => {
    const order = [4, 2, 0, 1, 3]; // 화면 1번 = 책 ⑤
    expect(renumber("정답 ③, ①②는 틀림", order)).toBe("정답 ②, ③④는 틀림");
    expect(bookLines("머리말\n① 가\n② 나\n④ 라\n⑤ 마\n\n맺음말", order)).toEqual(["머리말", "① 마", "③ 가", "④ 나", "⑤ 라", "맺음말"]);
  });

  it("5문제부터 단계를 매기고, 안 풀었거나 문제가 없는 단원은 약한 단원이 아니다", () => {
    const chapters = [chapter(1, 4, 0), chapter(2, 10, 6), chapter(3, 10, 2), chapter(4, 10, 10), chapter(5, 0, 0, 0), chapter(6, 3, 3, 3)];
    expect(chapters.map(level)).toEqual([0, 2, 1, 4, 0, 4]);
    expect(weakest(chapters).map((c) => c.no)).toEqual([3, 2]);
  });

  it("과목마다 10문제를 풀어야 점수를 어림한다", () => {
    const subjects = [1, 2, 3].map((id) => ({ id, period: id, title: "" }));
    const some = score(subjects, [chapter(1, 10, 8, 20, 1), chapter(1, 9, 9, 20, 2), chapter(1, 20, 10, 20, 3)]);
    expect(some).toMatchObject({ all: null, missing: 1 });
    expect(some.periods.map((p) => p.points)).toEqual([20, null, 13]);
    expect(daysLeft(new Date("2027-01-14T15:00:00Z"))).toBe(1);
  });
});
