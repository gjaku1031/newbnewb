import type { StoredGuide } from "./guide";
// 앱 전체에서 쓰는 도메인 타입. 지금은 목데이터용이지만 DB 스키마의 기준이 된다.

/** 중요도: 상 · 중 · 하 */
export type Priority = "high" | "mid" | "low";

/** 스토리 포인트: 1 잠깐, 2 반나절, 3 하루, 5 2~3일, 8 4일 이상 */
export type Points = 1 | 2 | 3 | 5 | 8;

/**
 * 항목(Item) — 일정과 할 일을 하나로 합친 단위.
 * - kind "event"  → 일정 (시간이 있고 완료 체크 없음)
 * - kind "task"   → 할 일. 하위 항목이 없으면 "단순 작업", 있으면 "작업"(달성률 %)으로 자동 구분
 * 유형(kind)은 고정이고, 분류 라벨은 자유 태그(tags)로 따로 붙인다.
 */
export type ItemKind = "event" | "task";

/** 작업 상태: 대기 · 진행 · 리뷰(내 몫은 끝났고 확인을 받는 중) · 완료 */
export type ItemStatus = "todo" | "doing" | "review" | "done";

/** 하위 항목 = 달성률을 만드는 체크리스트 (1단계만) */
export interface SubItem {
  id: string;
  title: string;
  done: boolean;
}

export interface Item {
  id: string;
  title: string;
  kind: ItemKind;
  /**
   * 시작과 끝 (ISO "YYYY-MM-DDTHH:mm"). 일정은 시작이 꼭 있다.
   * 작업은 날짜만 쓰고(00:00 ~ 23:59) 끝날이 마감일이다. null은 '모름'을 고른 것
   */
  start: string | null;
  end: string | null;
  allDay?: boolean;
  /** 아래 넷은 작업만 */
  priority?: Priority;
  status?: ItemStatus;
  points?: Points;
  /** 완료로 바꾼 날 (YYYY-MM-DD). 서버가 적는다 */
  doneOn?: string;
  /** 즐겨찾기 */
  starred?: boolean;
  /** 자유 태그 id (회의·개인·커스텀…) */
  tags: string[];
  subItems: SubItem[];
  /** 누가/어디서 받은 일인지 (이름 대신 직책) */
  from?: string;
  /** 작업은 업무 상세, 일정은 상세 내용 */
  description?: string;
  location?: string;
  /** 관련 위키 페이지 slug */
  wikiRefs: string[];
  /** 기다리는 것. 상태와 상관없이 적어 두면 '알아올 것'에 나온다 */
  waitingFor?: string;
  guide?: StoredGuide;
  createdAt: string;
}

export type SourceType =
  | "manual"
  | "guideline"
  | "boss_answer"
  | "peer_advice"
  | "note";

/** waiting = 글자만 저장하고 아직 정리하지 않음 */
export type SourceWikiStatus = "waiting" | "processing" | "done" | "failed";

/** 원본을 위키로 정리한 결과 */
export interface SourceWikiResult {
  /** 글자가 많아 앞부분만 저장했다는 말 */
  cut?: string;
  /** 새로 만든 페이지 slug */
  created: string[];
  /** 고치려고 변경을 올린 페이지 slug (모순 검토를 거쳐 반영) */
  updated: string[];
  /** Claude가 남긴 한 줄 (정리할 내용이 없었던 이유 등) */
  note?: string;
}

export interface Source {
  id: string;
  title: string;
  type: SourceType;
  fileType: "pdf" | "docx" | "xlsx" | "pptx" | "hwp" | "hwpx" | "text" | "image";
  addedAt: string;
  /** 위키로 정리한 상태 (정리 기능 전의 원본은 없음) */
  wiki?: { status: SourceWikiStatus } & Partial<SourceWikiResult>;
}

export interface WikiPage {
  slug: string;
  title: string;
  category: string;
  summary: string;
  /** 마크다운 본문 */
  body: string;
  /** 즐겨찾기 */
  starred?: boolean;
  sourceIds: string[];
  links: string[];
  updatedAt: string;
  createdAt: string;
}

export type Verdict = "ANSWER" | "ANSWER_WITH_CAVEAT" | "NEED_INFO";

export interface MissingItem {
  kind: "ask_person" | "find_document" | "clarify_question";
  target?: string;
  what: string;
  suggestedScript?: string;
  done?: boolean;
  /** 사용자가 알아온 답 */
  answer?: string;
}

export interface QuestionRecord {
  id: string;
  askedAt: string;
  question: string;
  verdict: Verdict;
  /** Claude가 스스로 매긴 확신도 0~1 */
  confidence: number;
  /** 왜 이렇게 답했는지 (Claude 설명) */
  rationale: string;
  answer?: string;
  citations: { wikiSlug: string; excerpt: string }[];
  missing: MissingItem[];
  status: "open" | "resolved";
  itemId?: string;
  feedback?: "up" | "down";
  modelId: string;
}
