"use client";

import { useSyncExternalStore } from "react";
import { ApiError, get, post } from "@/lib/api";
import type { Role } from "@/lib/role";
import type { Addition, AddPlace, Answer, Book, Favorite, Mock, NotePage, Overview, Picks, Question, Session, StartRequest } from "./types";

/** 공부 모듈의 API 부르기. 답은 인터넷이 끊겨도 잃지 않게 기기에 먼저 적고 보낸다 */

/** 지금 보는 시험 (exams.ts). 문제나 단원을 가리키지 않는 요청에만 붙인다. 사회복지사 1급이면 붙이지 않는다 */
let exam = 0;
const inExam = (path: string) => (exam ? `${path}?exam=${exam}` : path);
const examKey = (who: Role) => `study.exam.${who}`;
export const openExam = (who: Role) => (exam = Number(localStorage.getItem(examKey(who))) || 0);
export function keepExam(who: Role, no: number) {
  exam = no;
  localStorage.setItem(examKey(who), String(no));
}

export const api = {
  // 인터넷이 없을 때 나오는 받아 둔 것(public/study-sw.js)은 시험과 책장이 생기기 전 것일 수 있다
  overview: () => get<Overview>(inExam("study/overview")).then((found): Overview => ({ ...found, exams: found.exams ?? [], books: found.books ?? 0 })),
  favorites: () => get<Favorite[]>(inExam("study/favorites")),
  questions: (ids: string[]) => get<Question[]>(`study/questions?ids=${ids.join(",")}`),
  session: (id: string) => get<Session>(inExam(`study/sessions/${id}`)),
  start: (request: StartRequest) => post<Session>(inExam("study/sessions"), request),
  favorite: (questionId: string, on: boolean) => post("study/favorites", { questionId, on }),
  report: (questionId: string, on: boolean) => post("study/reports", { questionId, on }),
  note: (subject: number, chapter: number) => get<NotePage>(`study/notes/${subject}-${chapter}`),
  startPlan: () => post("study/plan", {}),
  cancelPlan: () => post("study/plan/cancel", {}),
  finishStep: (step: { subject: number; chapter: number; kind: "note" | "quiz" }) => post("study/plan/steps", step),
  marathonAgain: () => post("study/marathon/again", {}),
  mock: (no: number) => get<Mock>(`study/mocks/${no}`),
  startMock: (no: number, period: number) => post<Mock>("study/mocks", { no, period }),
  savePicks: (no: number, period: number, picks: Picks) => post("study/mocks/picks", { no, period, picks }),
  finishMock: (no: number, period: number, picks: Picks) => post<Mock>("study/mocks/finish", { no, period, picks }),
  memo: (memo: { subject: number; chapter: number; line: string; text: string }) => post("study/memos", memo),
  shelf: () => get<Book[]>("study/shelf"),
  bookPart: (id: string, part: number) => get<{ text: string }>(`study/shelf/${id}/${part}`).then((p) => p.text),
  bookPlace: (place: { id: string; block: number; percent: number }) => post("study/shelf/place", place),
};

/* ───────── 내가 더한 설명 ─────────
   말풍선 챗봇에서 넣으면 뒤에 떠 있는 노트나 해설에도 바로 나오게, 바뀐 것을 화면들에 알린다 */

type AddChange = (to: AddPlace, change: (now: Addition[]) => Addition[]) => void;
const watchers = new Set<AddChange>();
export const watchAdds = (run: AddChange) => {
  watchers.add(run);
  return () => void watchers.delete(run);
};
export const adds = {
  create: async (to: AddPlace, add: { id: string; line: { id: string; text: string } | null; text: string }) => {
    const made = await post<Addition>("study/adds", { to, ...add });
    watchers.forEach((run) => run(to, (now) => [...now.filter((a) => a.id !== made.id), made]));
  },
  /** 빈 글이면 지운다 */
  edit: async (to: AddPlace, id: string, text: string) => {
    await post("study/adds/edit", { id, text });
    watchers.forEach((run) => run(to, (now) => (text ? now.map((a) => (a.id === id ? { ...a, text } : a)) : now.filter((a) => a.id !== id))));
  },
};

export const reason = (error: unknown) => (error instanceof ApiError ? error.message : "인터넷 연결을 확인해 주세요.");

/* ───────── 아직 못 보낸 답 ─────────
   한 기기에서 사람을 바꿔 로그인할 수 있어 사람마다 따로 둔다 */

const listeners = new Set<() => void>();
const sending = new Map<Role, Promise<boolean>>();
let conflicted = () => {};
/** 같은 묶음을 다른 기기에서 먼저 풀어 답을 받지 않을 때 부른다 */
export const onConflict = (run: () => void) => {
  conflicted = run;
};

const keyOf = (who: Role) => `study.answers.${who}`;
function waiting(who: Role): Answer[] {
  try {
    return JSON.parse(localStorage.getItem(keyOf(who)) ?? "[]");
  } catch {
    return [];
  }
}
function keep(who: Role, list: Answer[]) {
  localStorage.setItem(keyOf(who), JSON.stringify(list));
  listeners.forEach((l) => l());
}

/** 답을 기기에 적고 보낸다. '헷갈려요'만 바꾼 같은 답(id)이면 앞의 것을 갈아끼운다 */
export function saveAnswer(answer: Answer) {
  keep(answer.who, [...waiting(answer.who).filter((a) => a.id !== answer.id), answer]);
  return sendAnswers(answer.who);
}

/** 남은 답을 푼 순서대로 보낸다. 다 보냈으면 true, 인터넷이 안 되면 false */
export function sendAnswers(who: Role) {
  const now = sending.get(who) ?? sendAll(who).finally(() => sending.delete(who));
  sending.set(who, now);
  return now;
}

async function sendAll(who: Role): Promise<boolean> {
  for (let next = waiting(who)[0]; next; next = waiting(who)[0]) {
    try {
      await post("study/answers", next);
    } catch (error) {
      // 서버가 받지 않는 답은 다시 보내도 같으니 버리고, 나머지(끊김, 로그인이 풀리거나 바뀜, 서버 오류)는 남겨 두고 나중에
      const refused = error instanceof ApiError && [400, 404, 409].includes(error.status);
      if (!refused) return false;
      console.warn("[공부] 서버가 받지 않은 답", next.questionId, error);
      conflicted();
    }
    const sent = JSON.stringify(next);
    // 보내는 사이 '헷갈려요'가 바뀌었으면 남겨 두고 한 번 더 보낸다
    keep(who, waiting(who).filter((a) => JSON.stringify(a) !== sent));
  }
  return true;
}

/** 아직 못 보낸 답의 수 */
export const useWaiting = (who: Role) =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => waiting(who).length,
    () => 0,
  );
