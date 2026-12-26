import type { AddPlace } from "@/modules/study/types";
import type { RawDraft, SeenMark } from "./workChat";

/** 공부 화면의 챗봇: 지금 보는 것과, 노트나 해설에 넣을 글의 미리보기 */

/** 공부 화면에서 지금 보는 문제. 내용은 서버가 찾아 붙인다 */
export interface ChatProblem {
  id: string;
  /** 화면에 놓인 선택지 순서 (원래 번호를 나열) */
  order: number[];
  /** 고른 선택지의 원래 번호, 모르겠으면 -1. '정답 확인' 전이면 null이고, 그때는 정답과 해설을 보내지 않는다 */
  picked: number | null;
}

/** 공부 화면에서 지금 보는 정리 노트 */
export interface ChatNote {
  subject: number;
  chapter: number;
  /** 사용자가 누른 줄의 id */
  line: string | null;
}

/** 지금 보는 것. lines는 화면에서만 쓰고 서버에 보내지 않는다. lines: 설명을 더할 수 있는 줄(노트의 줄, 문제의 선택지) */
export type ChatSeen = { name: string; lines: { id: string; text: string }[] } & ({ problem: ChatProblem; note?: undefined } | { note: ChatNote; problem?: undefined });
export const aboutOf = (seen: ChatSeen) => (seen.problem ? seen.problem.id : `${seen.note.subject}-${seen.note.chapter}`);
/** 지금 보는 것에 설명을 더할 수 있는지. 문제는 정답을 확인한 뒤에만 */
export const canAdd = (seen: ChatSeen) => !seen.problem || seen.problem.picked !== null;
export const markOf = (seen: ChatSeen): SeenMark => ({ about: aboutOf(seen), name: seen.name, ...(seen.problem && { order: seen.problem.order }), ...(!canAdd(seen) && { open: true }) });

/** 미리보기를 만드는 도구의 이름. 저장은 사용자가 '넣기'를 눌러야 된다 */
export const PREVIEW_TOOL = "preview_addition";

/** 넣을 곳이 정해진 미리보기 */
export interface Draft extends RawDraft {
  /** 넣을 노트나 문제와 그 이름 */
  to: AddPlace;
  name: string;
  /** 이 줄 아래에 넣는다. null이면 맨 끝 */
  line: { id: string; text: string } | null;
}

/** mark: 물을 때 보던 것(선택지 순서가 그때 것이어야 번호가 맞는다), seen: 같은 노트나 문제 */
export function toDraft(raw: RawDraft, mark: SeenMark, seen: ChatSeen): Draft {
  const place = raw.place.trim();
  // 문제의 자리는 화면에 놓인 선택지 번호다
  const id = seen.problem ? `${(mark.order ?? seen.problem.order)[Number.parseInt(place) - 1]}` : place.replace(/[[\]]/g, "");
  return {
    ...raw,
    text: raw.text.trim(),
    to: seen.problem ? { questionId: seen.problem.id } : { subject: seen.note.subject, chapter: seen.note.chapter },
    name: seen.problem ? `${seen.name} 해설` : seen.name,
    line: seen.lines.find((l) => l.id === id) ?? null,
  };
}

/** 쌓인 대화의 양 표시가 주황, 빨강이 되는 토큰 수 */
export const CHAT_LEVELS = { orange: 30_000, red: 50_000 } as const;
