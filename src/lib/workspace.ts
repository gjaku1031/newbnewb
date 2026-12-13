import type { Tag } from "@/lib/items";
import type {
  Caution,
  EveningBriefing,
  Item,
  MorningBriefing,
  QuestionRecord,
  RescheduleProposal,
  Source,
  WikiPage,
} from "@/lib/types";
import type { RevisionSummary, WikiComment } from "@/lib/wikiTypes";
import type { RunnerView } from "@/lib/jobs";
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
  questions: QuestionRecord[];
  cautions: Caution[];
  briefing: { morning: MorningBriefing | null; evening: EveningBriefing | null };
  reschedule: RescheduleProposal | null;
  /** Claude가 위키 주석 반영·모순 검토·브리핑을 할 수 있는지. 아직 옮기지 않아 늘 false (메모 정리는 runner) */
  claude: boolean;
  /** Claude 작업 실행기의 상태 — 메모 정리가 지금 되는지. 안내 문구는 lib/runnerNotice.ts */
  runner: RunnerView;
  /** Claude Desktop(MCP) 연결 — 마지막 호출은 UTC "YYYY-MM-DD HH:mm:ss" */
  mcp: { connections: number; lastUsedAt: string | null };
  /** 대시보드 알림 설정 (아침 브리핑 시각·요일, 0=일 … 6=토) */
  settings: { morningTime: string; days: number[] };
}

export interface WikiData {
  /** historyAt: 이 문서의 변경 이력이 마지막으로 바뀐 때 (화면이 이력을 다시 받을지 정하는 데만 쓴다) */
  pages: (WikiPage & { historyAt?: string })[];
  /** hasText: 저장한 글자가 있는지 (내려받을 수 있음) */
  sources: (Source & { hasText: boolean })[];
  /** 검토 중·확인 대기인 변경과, 메모가 가리키는 변경만 */
  revisions: RevisionSummary[];
  comments: WikiComment[];
}
