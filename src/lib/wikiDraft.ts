import type { PageContent, WikiComment } from "./wikiTypes";

/** 업무 가이드의 채팅이 만드는 초안. 사람이 '확정'을 눌러야 들어간다 */
export interface GuideDraft {
  /** 같은 초안은 대화를 다시 열어도 같은 번호라 두 번 들어가지 않는다 */
  id: string;
  /** 이번 업무의 가이드 전체. 없으면 지금 것을 그대로 둔다 */
  guide?: string;
  /** 가이드의 바탕이 된 위키와, Claude가 읽은 때의 그 글 */
  page?: { slug: string; rev: string };
  /** 위키도 바꿀 것이 있을 때만 */
  wiki?: WikiDraft;
}

export interface WikiDraft extends PageContent {
  id: string;
  /** 고칠 문서. 새 문서면 null */
  slug: string | null;
  /** Claude가 읽은 때의 그 문서 (revOf). 그사이 바뀌었으면 넣지 않는다 */
  rev?: string;
  category: string;
  /** 이 초안에 반영한 주석. 확정하면 지운다. text는 Claude가 읽은 글이라, 그 뒤에 고친 주석은 남는다 */
  comments?: { id: string; text: string }[];
}

/** 위키에 넣은 것. id는 되돌릴 때 쓴다 */
export interface KeptWiki {
  id: string;
  slug: string;
  before: PageContent | null;
  after: PageContent;
  /** 함께 지운 주석. 되돌리면 다시 단다 */
  comments?: Pick<WikiComment, "id" | "anchor" | "text" | "at">[];
}

/** Claude에게 한 줄로 보이는 글. 묶음을 먼저 닫거나 다른 문서인 척하지 못하게 한다 */
export const safe = (t: string) => t.replace(/<(?=\/?(위키|지금_업무|지금_보는_위키))/g, "‹");
export const attr = (t: string) => safe(t).replace(/["\r\n]/g, " ");

/** 초안에 반영한 주석 가운데 아직 달려 있는 것. 그 뒤에 고친 주석은 뺀다 */
export function reflected<C extends { id: string; text: string }>(draft: WikiDraft, comments: C[]): C[] {
  const read = new Map(draft.comments?.map((c) => [c.id, c.text]));
  return comments.filter((c) => read.get(c.id) === attr(c.text));
}
/** 확정한 글이 지금 위키에 그대로 있는지. comments: 그 글에 달린 주석 */
export const isKept = (draft: WikiDraft, page: PageContent | undefined, comments: { id: string; text: string }[]) =>
  !!page && page.title === draft.title && page.summary === draft.summary.trim() && page.body === draft.body && !reflected(draft, comments).length;
/** 새 글의 주소. 같은 초안은 늘 같은 주소다 */
export const slugOf = ({ id, slug }: Pick<WikiDraft, "id" | "slug">) => slug ?? `note-${id.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16)}`;

/** 대화에 붙이는 업무 */
export interface TalkTask {
  /** 저장한 업무. 이전 업무를 찾을 때 자기를 뺀다 */
  id?: string;
  title: string;
  detail: string;
  start: string | null;
  end: string | null;
  /** 마친 업무 */
  done?: boolean;
  /** 지금 가이드와, 그 바탕이 된 위키 */
  guide?: string;
  page?: string;
}

/** 글이 바뀌었는지 알아보는 짧은 번호. 화면과 서버가 같은 값을 낸다 */
export function revOf({ title, summary, body }: PageContent): string {
  const text = JSON.stringify([title, summary, body]);
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, "0")).join("");
}

export const RECORDS = "## 회차별 기록";
/** 위키 글에서 일하는 방법만. 지난 기록과 확인할 것은 가이드에 옮기지 않는다 */
export const methodOf = (body: string) =>
  body
    .split(/^(?=## )/m)
    .filter((part) => !/^## (회차별 기록|확인할 것)\s*(\n|$)/.test(part))
    .join("")
    .trim();

/** 번호와 꾸밈만 다른 줄은 같은 줄로 본다 */
const bare = (line: string) => line.replace(/^\s*([-*]|\d+\.|##|>)\s+/, "").replace(/[\s*`]+/g, "");
const isText = (line: string) => !!bare(line) && !/^[|\s:-]+$/.test(line);

/** fresh: 새로 쓰거나 바꾼 줄의 번호, gone: 바뀌거나 빠진 예전 줄 */
export function changes(before: string, after: string): { fresh: Set<number>; gone: string[] } {
  const [old, now] = [before.split("\n"), after.split("\n")];
  const [had, has] = [new Set(old.map(bare)), new Set(now.map(bare))];
  return { fresh: new Set(now.flatMap((l, i) => (isText(l) && !had.has(bare(l)) ? [i] : []))), gone: old.filter((l) => isText(l) && !has.has(bare(l))).map((l) => l.trim()) };
}
