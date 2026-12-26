/**
 * 채팅: 이 서버(VM)에서 켜 둔 Claude Code 세션과 나누는 대화. 브라우저 ↔ Worker(src/worker/workChat.ts) ↔ src/chatd
 * work: newb-newb 폴더의 세션, study: 공부 화면의 챗봇, guide: 업무 가이드를 만들고 위키를 다듬는 대화
 */
import type { GuideDraft } from "./wikiDraft";

export const SPACES = ["work", "study", "guide"] as const;
export type Space = (typeof SPACES)[number];

export interface WorkSession {
  id: string;
  title: string;
  /** 마지막으로 쓴 때 (ISO) */
  at: string;
  /** open: 터미널에서 열려 있음(이어 쓰면 섞이므로 사본으로), answering: 여기서 물은 것에 답하는 중 */
  state?: "open" | "answering";
}
/** 질문할 때 같이 보던 문제나 노트 */
export interface SeenMark {
  /** 문제의 번호(24-06-06)나 노트의 과목-단원(6-6) */
  about: string;
  name: string;
  /** 문제: 화면에 놓인 선택지 순서 (원래 번호를 나열) */
  order?: number[];
  /** 문제: 아직 '정답 확인' 전 */
  open?: boolean;
}
/** 노트나 해설에 넣을 글의 미리보기. id로 저장하므로 여러 번 눌러도 한 번만 들어간다 */
export interface RawDraft {
  id: string;
  place: string;
  text: string;
}
export interface WorkMessage {
  role: "user" | "assistant";
  text: string;
  seen?: SeenMark;
  draft?: RawDraft;
  guide?: GuideDraft;
  /** 버튼으로 고를 답 */
  choices?: string[];
}
export interface WorkTalk extends WorkSession {
  messages: WorkMessage[];
  /** 앞부분이 더 있지만 보내지 않음 */
  cut?: boolean;
  /** 쌓인 대화의 토큰 수 */
  tokens?: number;
}
/** '/'로 고르는 명령 */
export interface WorkCommand {
  name: string;
  about: string;
  /** 뒤에 적을 것. 없으면 고르자마자 보낸다 */
  hint: string;
}

/** 고를 수 있는 모델. 목록은 Claude Code가 준 그대로라 새 버전이 나오면 저절로 바뀐다 */
export interface WorkModel {
  value: string;
  name: string;
  efforts: string[];
  /** 지난 버전 */
  old?: boolean;
}
/** 이 채팅에서 쓸 수 있는 것과, 고르지 않았을 때의 모델과 effort */
export interface WorkOptions {
  commands: WorkCommand[];
  models: WorkModel[];
  model?: string;
  effort?: string;
}

/** 답이 흘러오는 줄(NDJSON) 하나. 빈 줄은 연결을 살려 두는 것 */
export type WorkEvent = { id: string } | { text: string } | { tool: string } | { draft: RawDraft } | { guide: GuideDraft } | { choices: string[] } | { tokens: number } | { end: true } | { error: string };

export const WORK_CHAT_MAX = 20_000;
export const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** 글이 명령이면 그 이름 */
export const commandOf = (text: string) => /^\/([\w:-]+)(?=\s|$)/.exec(text)?.[1];
