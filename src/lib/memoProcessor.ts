/** 메모 정리 결과의 모양: 정리본 + 만들 항목·위키에 넣을 줄 (만드는 쪽 src/runner/kinds/newb-memo.ts) */

export interface PlannedEvent {
  title: string;
  date: string;
  time?: string;
  location?: string;
  from?: string;
}

export interface PlannedTask {
  title: string;
  /** 날짜(YYYY-MM-DD). null은 '모름' */
  start: string | null;
  end: string | null;
  from?: string;
}

export interface PlannedWiki {
  /** 없으면 title로 새 페이지를 만든다 */
  slug?: string;
  title?: string;
  line: string;
}

export interface MemoPlan {
  cleaned: string;
  events: PlannedEvent[];
  tasks: PlannedTask[];
  wiki: PlannedWiki[];
}

/** 처리기가 고를 수 있는 위키 페이지 */
export interface WikiPageRef {
  slug: string;
  title: string;
  summary: string;
}
