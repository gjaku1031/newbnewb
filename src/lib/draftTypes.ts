import type { LogDraft, LogDraftInput } from "./workLog";

/** 저장하지 않은 창에서 Claude에게 부탁하는 것 (POST rpc askDraft → GET drafts/:id) */

/* 보고 다듬기 */
export interface PolishInput {
  text: string;
  pages: { slug: string; title: string; body: string }[];
}
export interface Polished {
  text: string;
  /** 쓴 양식이 있는 위키. 없으면 말투만 다듬었다 */
  page?: { slug: string; title: string };
  form?: string;
}

export interface DraftKinds {
  "newb.polish": { input: { text: string }; result: Polished };
  /** 업무일지 나누기. 차일업무 후보(waiting)는 Worker가 칸반에서 붙인다 */
  "newb.worklog": { input: { day: string } & Pick<LogDraftInput, "entries">; result: LogDraft };
}
export type DraftKind = keyof DraftKinds;
