import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { D1Database } from "@cloudflare/workers-types";
import type { Role } from "@/lib/role";
import { examOfQuestion, examOfSubject, examOfWhose, whoseOf } from "@/modules/study/exams";
import { roundOf } from "@/modules/study/logic";
import { guess, next } from "@/modules/study/nav";
import { checkPack, type PackFile } from "@/modules/study/pack";
import { decode, framed, pieces, SANDBOX, titleOf } from "@/modules/study/shelf";
import { DONT_KNOW, type Overview, type Session } from "@/modules/study/types";
import type { Ctx } from "@/worker/context";
import { studyApi } from "@/worker/study";
import { describeNote, describeQuestion } from "@/worker/study/describe";
import * as study from "@/worker/study/service";
import { testDb } from "./d1";

/** 올린 시험과 HTML 책. 사회복지사 1급의 계획과 기록에 섞이지 않는지가 가장 중요하다 */

let d1: D1Database;
let close: () => Promise<void>;
beforeAll(async () => ({ d1, close } = await testDb()));
afterAll(() => close());

const TABLES = ["exams", "books", "book_parts", "book_places", "plans", "steps", "attempts", "states", "sessions", "memos", "adds", "notes", "questions", "chapters", "subjects"];
beforeEach(async () => {
  await d1.batch([
    ...TABLES.map((t) => d1.prepare(`delete from study_${t}`)),
    d1.prepare("insert into study_subjects values (1, 1, '첫 과목')"),
    d1.prepare("insert into study_chapters values (1, 1, '첫 장')"),
    ...["24-01-01", "24-01-02"].map((id) => d1.prepare("insert into study_questions (id, subject, chapter, freq, rate, stem, choices, answer, explanation) values (?, 1, 1, 4, 50, '문제', '[\"가\",\"나\",\"다\"]', 2, '풀이')").bind(id)),
  ]);
});

const ORIGIN = "http://localhost";
async function call<T>(role: Role, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const request = new Request(`${ORIGIN}/api/study/${path}`, { method, ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const res = await studyApi({ env: { DB: d1 }, request } as unknown as Ctx, path.split("?")[0], { role } as never);
  return (await res.json()) as T;
}
const example = () => /```json\n([^]*?)```/.exec(readFileSync("docs/STUDY_FILES.md", "utf8"))![1];
const pack = () => {
  const read = checkPack(example());
  if (!read.ok) throw new Error(read.problems.join("\n"));
  return read.pack;
};
async function upload({ exam: title, subjects }: PackFile) {
  const { exam } = await call<{ exam: number }>("owner", "POST", "packs", { exam: title, subjects: subjects.map((s) => ({ ...s, chapters: s.chapters.map((c) => ({ no: c.no, title: c.title })) })) });
  for (const s of subjects)
    for (const c of s.chapters) {
      await call("owner", "POST", "packs/questions", { exam, subject: s.no, chapter: c.no, questions: c.questions });
      if (c.note) await call("owner", "POST", "packs/note", { exam, subject: s.no, chapter: c.no, note: c.note });
    }
  return exam;
}
const solve = async (role: Role, exam: number, picked: number) => {
  const s = await call<Session>(role, "POST", `sessions${exam ? `?exam=${exam}` : ""}`, { from: "pick", scope: { kind: "all" }, freq: 0, first: "mix", count: 100 });
  for (const [pos, questionId] of s.ids.entries()) await call(role, "POST", "answers", { who: role, id: crypto.randomUUID(), sessionId: s.id, pos, questionId, picked, unsure: false, ms: 1 });
  return s;
};

describe("시험 번호", () => {
  it("과목, 문제, 기록에서 시험을 안다", () => {
    expect([examOfSubject(8), examOfSubject(102)]).toEqual([0, 1]);
    expect([examOfQuestion("24-06-06"), examOfQuestion("x12-2-1-15")]).toEqual([0, 12]);
    expect([whoseOf("owner", 0), whoseOf("owner", 3)]).toEqual(["owner", "owner:3"]);
    expect([examOfWhose("study"), examOfWhose("study:3")]).toEqual([0, 3]);
    expect([roundOf("24-06-06"), roundOf("x1-2-1-15")]).toEqual(["24회 6번", "15번"]);
  });
});

describe("문제 파일 검사", () => {
  it("docs/STUDY_FILES.md의 예시는 통과한다", () => {
    expect(checkPack(example())).toMatchObject({ ok: true, pack: { exam: "NCS" } });
  });

  it("틀린 곳을 과목, 단원, 문제 번호로 알려 준다", () => {
    const wrong = (change: (q: Record<string, unknown>) => void) => {
      const data = JSON.parse(example());
      change(data.subjects[0].chapters[0].questions[0]);
      const read = checkPack(JSON.stringify(data));
      return read.ok ? [] : read.problems;
    };
    expect(wrong((q) => (q.answer = 5))).toEqual(["수리능력 1장 문제 1번 정답: 선택지 수보다 커요"]);
    expect(wrong((q) => (q.choiceWhy = ["하나"]))).toEqual(["수리능력 1장 문제 1번 선택지 설명: 선택지와 수가 같아야 해요"]);
    expect(wrong((q) => (q.why = ["정답은 ③이다"]))[0]).toMatch(/^수리능력 1장 문제 1번 해설 1번째: ①~⑤ 대신/);
    expect(wrong((q) => (q.choices = ["① 가", "② 나", "③ 다", "④ 라"]))).toEqual(["수리능력 1장 문제 1번 선택지: 앞의 ①~⑤는 빼야 해요"]);
    expect(wrong((q) => delete q.stem)[0]).toMatch(/^수리능력 1장 문제 1번 문제: .*[가-힣]/);
    expect(wrong((q) => (q.score = 3))[0]).toContain("score");
  });

  it("끊긴 파일과 겹친 번호를 받지 않는다", () => {
    expect(checkPack('{"exam":')).toEqual({ ok: false, problems: ["JSON 파일이 아니거나 중간에 끊겼어요"] });
    const data = JSON.parse(example());
    data.subjects[0].chapters[0].questions.push(data.subjects[0].chapters[0].questions[0]);
    expect(checkPack(JSON.stringify(data))).toEqual({ ok: false, problems: ["수리능력 1장: 문제 번호가 겹쳐요: 1"] });
  });
});

describe("올린 시험", () => {
  it("문제와 노트가 들어가고, 두 번 올려도 같다", async () => {
    const exam = await upload(pack());
    expect(await upload(pack())).toBe(exam);
    const o = await call<Overview>("study", "GET", `overview?exam=${exam}`);
    expect(o).toMatchObject({ exams: [{ no: 1, title: "NCS" }], subjects: [{ id: 102, period: 0, title: "수리능력" }], plan: null, mocks: [] });
    expect(o.chapters).toMatchObject([{ subject: 102, no: 1, total: [1, 0, 0], hasNote: true }]);
    const [q] = await study.loadQuestions(d1, "study:1", ["x1-2-1-1"]);
    expect(q).toMatchObject({ answer: 2, explanation: "", figures: [{ kind: "table" }, { kind: "svg" }], detail: { tip: "증가율은 처음 값으로 나눈다" }, notices: [{ title: "출처" }] });
    const text = describeQuestion(q, [3, 2, 1, 0], DONT_KNOW);
    expect(text).toContain("2024 | 200");
    expect(text).toContain("(그림) 막대그래프");
    expect(text).not.toContain("책에 실린 해설");
    expect(describeQuestion(q, [3, 2, 1, 0], null)).not.toContain("25%다");
    const page = await study.loadNote(d1, "study:1", 102, 1);
    expect(page.title).toBe("수리능력 1장 자료 해석");
    expect(page.note.lines.map((l) => l.kind)).toEqual(["title", "text", "figure"]);
    expect(page.note.quiz[0].questionId).toBe("x1-2-1-1");
    expect(describeNote(page, null)).toContain("50 | 60 | 20%");
  });

  it("사회복지사 1급의 화면, 고르기, 회독에 섞이지 않는다", async () => {
    const before = await call<Overview>("study", "GET", "overview");
    await call("study", "POST", "plan", {});
    const exam = await upload(pack());
    const after = await call<Overview>("study", "GET", "overview");
    expect({ ...after, exams: [], plan: null }).toEqual({ ...before, chapters: before.chapters.map((c) => ({ ...c, left: 2 })) });

    // 올린 시험을 풀어도 사회복지사의 오늘 센 문제, 복습, 못 맞힌 문제는 그대로다
    expect((await solve("study", exam, 0)).ids).toEqual(["x1-2-1-1"]);
    const now = await call<Overview>("study", "GET", "overview");
    expect(now).toEqual(after);
    expect((await call<Overview>("study", "GET", `overview?exam=${exam}`)).chapters[0]).toMatchObject({ seen: 1, wrong: [1, 0, 0] });

    // 사회복지사 문제를 다 풀면 올린 시험의 문제가 남아 있어도 2회독으로 넘어간다
    expect((await solve("study", 0, 2)).ids.sort()).toEqual(["24-01-01", "24-01-02"]);
    const second = await call<Session>("study", "POST", "sessions", { from: "plan", step: { kind: "mix", round: 2, count: 50 } });
    expect(second.ids.sort()).toEqual(["24-01-01", "24-01-02"]);
    expect((await call<Overview>("study", "GET", "overview")).plan!.round).toBe(2);
  });

  it("즐겨찾기와 주석도 시험마다 따로다. 계획과 모의고사는 없다", async () => {
    const exam = await upload(pack());
    await call("owner", "POST", "favorites", { questionId: "x1-2-1-1", on: true });
    await call("owner", "POST", "favorites", { questionId: "24-01-01", on: true });
    const ids = async (path: string) => (await call<{ id: string }[]>("owner", "GET", path)).map((f) => f.id);
    expect(await ids("favorites")).toEqual(["24-01-01"]);
    expect(await ids(`favorites?exam=${exam}`)).toEqual(["x1-2-1-1"]);
    const { note } = await study.loadNote(d1, "owner:1", 102, 1);
    const line = note.lines.find((l) => l.kind === "text")!;
    await call("owner", "POST", "memos", { subject: 102, chapter: 1, line: "id" in line ? line.id : "", text: "내 주석" });
    expect(Object.values((await call<{ memos: object }>("owner", "GET", "notes/102-1")).memos)).toEqual(["내 주석"]);
    // 앞에 줄을 넣어 다시 올려도 주석은 같은 줄에 남는다
    const changed = pack();
    changed.subjects[0].chapters[0].note!.lines.unshift({ text: "새로 넣은 줄" });
    await upload(changed);
    const page = await study.loadNote(d1, "owner:1", 102, 1);
    expect(page.note.lines.find((l) => l.kind === "text" && page.memos[l.id])).toMatchObject({ text: "text" in line ? line.text : "" });
    for (const path of [`plan?exam=${exam}`, `mocks?exam=${exam}`, `marathon/again?exam=${exam}`]) await expect(call("owner", "POST", path, {})).rejects.toMatchObject({ status: 404 });
  });

  it("지우면 그 시험의 것만 푼 기록까지 사라진다", async () => {
    const exam = await upload(pack());
    await solve("study", exam, 0);
    await solve("study", 0, 0);
    await call("owner", "POST", "packs/delete", { exam });
    const left = async (sql: string) => (await d1.prepare(`select count(*) n from ${sql}`).first<{ n: number }>())!.n;
    expect(await left("study_states where who like '%:%'")).toBe(0);
    expect(await left("study_attempts")).toBe(2);
    expect(await left("study_questions")).toBe(2);
    expect(await left("study_subjects")).toBe(1);
    await expect(call("owner", "POST", "packs/delete", { exam: 0 })).rejects.toThrow();
    expect(await left("study_questions")).toBe(2);
  });

  it("올리고 지우는 것은 주인만 한다", async () => {
    for (const path of ["packs", "packs/questions", "packs/note", "packs/delete", "shelf/edit/part", "shelf/edit/book", "shelf/edit/delete"]) await expect(call("study", "POST", path, {})).rejects.toMatchObject({ status: 403 });
  });
});

describe("HTML 책", () => {
  it("책에서 뒤로 가면 책장, 그다음은 들어온 곳이다", () => {
    expect(guess("book-1f")).toEqual(["home", "notes", "books", "book-1f"]);
    expect(next(["home", "books"], "book-1f")).toEqual(["home", "books", "book-1f"]);
    expect(next(["home", "notes", "books", "upload"], "books")).toEqual(["home", "notes", "books"]);
  });

  const put = async (title: string, ...texts: string[]) => {
    const id = crypto.randomUUID();
    for (const [part, text] of texts.entries()) await call("owner", "POST", "shelf/edit/part", { id, part, text });
    await call("owner", "POST", "shelf/edit/book", { id, title, parts: texts.length });
    return id;
  };

  it("조각이 다 와야 보이고, 읽던 자리는 사람마다 따로다", async () => {
    const id = crypto.randomUUID();
    await call("owner", "POST", "shelf/edit/part", { id, part: 0, text: "가" });
    await expect(call("owner", "POST", "shelf/edit/book", { id, title: "책", parts: 2 })).rejects.toMatchObject({ status: 409 });
    expect(await call("study", "GET", "shelf")).toEqual([]);
    await expect(call("study", "GET", `shelf/${id}/0`)).rejects.toMatchObject({ status: 404 });
    await call("owner", "POST", "shelf/edit/part", { id, part: 1, text: "나" });
    await call("owner", "POST", "shelf/edit/book", { id, title: "책", parts: 2 });
    expect(await call("study", "GET", `shelf/${id}/1`)).toEqual({ text: "나" });
    await call("study", "POST", "shelf/place", { id, block: 7, percent: 40 });
    expect(await call("study", "GET", "shelf")).toEqual([{ id, title: "책", parts: 2, block: 7, percent: 40 }]);
    expect(await call("owner", "GET", "shelf")).toMatchObject([{ block: 0, percent: 0 }]);
    expect((await call<Overview>("study", "GET", "overview")).books).toBe(1);
  });

  it("같은 이름이면 바꾸고 읽던 자리를 옮긴다. 지우면 남는 것이 없다", async () => {
    const old = await put("인지", "옛 글");
    await call("study", "POST", "shelf/place", { id: old, block: 3, percent: 20 });
    const id = await put("인지", "새 글");
    expect(await call("study", "GET", "shelf")).toEqual([{ id, title: "인지", parts: 1, block: 3, percent: 20 }]);
    await call("owner", "POST", "shelf/edit/delete", { id });
    for (const t of ["books", "book_parts", "book_places"]) expect(await d1.prepare(`select count(*) n from study_${t}`).first()).toEqual({ n: 0 });
  });

  it("글자를 나눴다 이으면 그대로다. 이모지를 가르지 않고, 옛 한글 문자표도 읽는다", () => {
    const text = `${"가".repeat(199_999)}😀${"나".repeat(250_000)}`;
    expect(pieces(text).join("")).toBe(text);
    expect(pieces(text).every((p) => p.length <= 200_000 && !/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(p))).toBe(true);
    expect(decode(new Uint8Array([0xb0, 0xa1]))).toBe("가");
    expect(titleOf("<title> 가 &amp;\n 나 </title>", "a.html")).toBe("가 & 나");
    expect(titleOf("<p>글", "내 책.html")).toBe("내 책");
  });

  it("책은 newb와 떼어 놓은 틀에서 열고, 읽던 자리를 알리는 글은 head 안에 넣는다", () => {
    expect(SANDBOX).not.toContain("allow-same-origin");
    expect(framed('<!doctype html><html><head lang="ko"><title>x', { block: 0, percent: 0 })).toMatch(/^<!doctype html><html><head lang="ko"><script>/);
    expect(framed("<!DOCTYPE html><header>머리", { block: 0, percent: 0 })).toMatch(/^<!DOCTYPE html><script>/);
    expect(framed("<p>글", { block: 0, percent: 0 })).toMatch(/^<!doctype html><script>/);
  });
});
