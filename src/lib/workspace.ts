import type { Tag } from "@/lib/items";
import type {
  Item,
  Source,
  WikiPage,
} from "@/lib/types";
import type { WikiComment } from "@/lib/wikiTypes";
import type { RunnerView } from "@/lib/jobs";
import type { Alert, KakaoState, Note, Report, Room } from "@/lib/kakaoTypes";
import type { Memo } from "@/lib/memoTypes";

/**
 * 작업공간 스냅샷 — 1인용 앱이라 화면에 필요한 데이터를 한 번에 내려준다.
 * 서버 전용 정보(사람 이름, 내부 메모, 자료 제공자)는 들어가지 않는다.
 */
export interface WorkspaceSnapshot {
  /** 서버가 스냅샷을 만든 시각 (ms) — 더 새 스냅샷인지 비교용 */
  version: number;
  /** 서버 기준 한국 시간 "YYYY-MM-DDTHH:mm" */
  now: string;
  items: Item[];
  tags: Tag[];
  wiki: WikiData;
  memos: Memo[];
  /** 위에 있는 것부터 */
  notes: Note[];
  /** 카톡에서 읽은 것 (새 것부터) */
  alerts: Alert[];
  rooms: Room[];
  /** 보낸 보고 (새 것부터) */
  reports: Report[];
  kakao: KakaoState;
  /** Claude 작업 실행기의 상태 — 맡긴 일이 지금 되는지. 안내 문구는 lib/runnerNotice.ts */
  runner: RunnerView;
  /** readTime: 매일 카톡을 읽을 시각 (HH:mm) */
  settings: { readTime: string };
}

export interface WikiData {
  pages: WikiPage[];
  /** hasText: 저장한 글자가 있는지 (내려받을 수 있음) */
  sources: (Source & { hasText: boolean })[];
  comments: WikiComment[];
}
