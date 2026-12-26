/** 업무 가이드 — 업무마다 하나. 위키에 있는 일반적인 방법을 이번 업무에 맞게 채운 글. 채팅이 쓰고 사람이 '확정'한다 */

export interface GuideFile {
  name: string;
  /** 바이트 */
  size: number;
  /** 뽑은 글자를 저장한 원본 문서 */
  sourceId?: string;
  from: string;
}
export interface Guide {
  /** 마크다운. 문서만 올렸으면 빈 글 */
  text: string;
  /** 바탕이 된 위키. rev: 맞춘 때의 그 글 (revOf). 지금 글과 다르면 위키가 바뀐 것이다 */
  page?: { slug: string; title: string; rev?: string };
  /** 위키와 다른 줄의 번호 (이번 업무에 맞춘 곳) */
  fresh?: number[];
  /** 마친 뒤 위키에 남겼거나, 남길 것이 없다고 했다 */
  recorded?: true;
  files: GuideFile[];
}

/** 예전 모양: 위키의 줄을 그대로 옮긴 세 묶음. 저장된 것이 아직 있을 수 있다 */
interface OldLine {
  text: string;
  from: { kind: "wiki" | "task" | "me"; label: string; id?: string };
}
export interface OldGuide {
  do: OldLine[];
  dont: OldLine[];
  ref: OldLine[];
  files: GuideFile[];
}
export type StoredGuide = Guide | OldGuide;

export const emptyGuide = (): Guide => ({ text: "", files: [] });

/** 저장된 가이드를 지금 모양으로 */
export function readGuide(stored?: StoredGuide): Guide {
  if (!stored) return emptyGuide();
  if ("text" in stored) return stored;
  const lines = [...stored.do, ...stored.dont, ...stored.ref];
  const text = lines.map((l) => (/^\s*([-*>|]|\d+\.|##)\s|\n/.test(l.text) ? l.text : `- ${l.text}`)).join("\n\n");
  const from = lines.find((l) => l.from.kind === "wiki" && l.from.id)?.from;
  return { text, ...(from && { page: { slug: from.id!, title: from.label.replace(/^위키 · /, "") } }), files: stored.files };
}

/** 마친 업무인데 이번에 정한 것을 아직 위키에 남기지 않았다 */
export const toRecord = (guide: Guide, done: boolean) => done && !!guide.text && !guide.recorded;
