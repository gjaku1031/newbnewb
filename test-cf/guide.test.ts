import { describe, expect, it } from "vitest";
import { missing, pagesOf, toChoices, toDraft } from "@/chatd/guide";
import { readGuide, toRecord } from "@/lib/guide";
import { changes, isKept, methodOf, reflected, revOf, type GuideDraft } from "@/lib/wikiDraft";
import { GuideInput } from "@/worker/validation";
import { GUIDE_STYLE, pick, WIKI_STYLE } from "@/runner/kinds/wikiStyle";

/** 업무 가이드: 위키의 방법을 이번 업무에 맞춘 글과, 그 초안 */

const BODY = "- **할 일**: 잔치\n\n## 1단계. 준비\n\n1. 선물을 산다\n2. 라벨을 붙인다\n\n## 회차별 기록\n\n| 회차 | 선물 |\n|---|---|\n| 이전 | 휴지 |\n\n## 확인할 것\n\n- **질문**: 몇 시?";
const REV = "aaaaaaaaaaaaaaaa";
const TASK = `업무: 잔치\n\n<위키 slug="party" rev="${REV}" now="yes" title="생신 잔치">\n${BODY}\n</위키>\n위 문서에 달린 주석:\n- [c1] “1. 선물을 산다” 줄\n  휴지로\n- [c-2] 글 전체\n  - [c9] 아닌 것\n\n<위키 slug="other" rev="bbbbbbbbbbbbbbbb" title="다른 글">\n글\n</위키>`;

describe("초안", () => {
  const pages = pagesOf(TASK);
  const wiki = { slug: "party", title: "생신 잔치", category: "", summary: "요약", body: "## 1단계. 준비\r\n" };

  it("붙인 글에서 위키의 번호와 본문을 읽는다", () => {
    expect([...pages.keys()]).toEqual(["party", "other"]);
    expect(pages.get("party")).toEqual({ rev: REV, body: BODY, comments: new Map([["c1", "휴지로"], ["c-2", "- [c9] 아닌 것"]]) });
    expect(pages.get("other")!.comments.size).toBe(0);
  });

  it("가이드만, 위키만, 둘 다 보일 수 있고 읽은 때의 번호가 붙는다", () => {
    expect(toDraft({ guide: "글 ", page: "party", wiki: null }, "toolu_1", pages)).toMatchObject({ guide: "글", page: { slug: "party", rev: REV } });
    const only = toDraft({ guide: null, page: null, wiki }, "toolu_1", pages);
    expect(only).toMatchObject({ wiki: { slug: "party", rev: REV, category: "일반", body: "## 1단계. 준비" } });
    expect(only).not.toHaveProperty("guide");
    expect(toDraft({ guide: "글", page: null, wiki: { ...wiki, slug: null } }, "toolu_1", pages)).toMatchObject({ wiki: { slug: null } });
  });

  it("반영한 주석은 읽은 글과 함께 온다. 그 글에 달리지 않은 주석은 적을 수 없고, 그 뒤에 고친 주석은 지울 것에서 빠진다", () => {
    const got = toDraft({ wiki: { ...wiki, comments: ["c1", "c1"] } }, "toolu_1", pages) as GuideDraft;
    expect(got.wiki!.comments).toEqual([{ id: "c1", text: "휴지로" }]);
    expect(toDraft({ wiki: { ...wiki, slug: "other", comments: ["c1"] } }, "toolu_1", pages)).toContain("comments");
    expect(reflected(got.wiki!, [{ id: "c1", text: "휴지로" }, { id: "c-2", text: "다름" }])).toHaveLength(1);
    expect(reflected(got.wiki!, [{ id: "c1", text: "휴지 말고 수건으로" }])).toEqual([]);
    const page = { title: got.wiki!.title, summary: got.wiki!.summary, body: got.wiki!.body };
    expect([isKept(got.wiki!, page, []), isKept(got.wiki!, page, [{ id: "c1", text: "휴지로" }]), isKept(got.wiki!, undefined, [])]).toEqual([true, false, false]);
  });

  it("쓸 수 없는 초안은 까닭을 돌려준다", () => {
    for (const [input, why] of [
      [{ guide: "", page: null, wiki: null }, "하나는"],
      [{ guide: "글", page: "none", wiki: null }, "page"],
      [{ guide: "글", page: null, wiki: { ...wiki, slug: "none" } }, "slug"],
      [{ guide: "글", page: null, wiki: { ...wiki, title: " " } }, "title"],
      [{ guide: "가".repeat(50_001), page: null, wiki: null }, "길다"],
    ] as const) expect(toDraft(input, "toolu_1", pages)).toContain(why);
  });

  it("위키의 단계가 빠지면 알려 준다. 지난 기록과 확인할 것은 빠져도 된다", () => {
    const at = (guide: string) => missing(toDraft({ guide, page: "party", wiki: null }, "toolu_1", pages) as Exclude<ReturnType<typeof toDraft>, string>, pages);
    expect(at("1. 초코파이를 산다")).toEqual(["1단계. 준비"]);
    expect(at("## 1단계. 준비\n\n1. 초코파이를 산다")).toEqual([]);
  });

  it("고를 답은 서로 다른 2~4개", () => {
    expect(toChoices({ choices: ["같은 업무예요", " 다른 업무예요 "] })).toEqual(["같은 업무예요", "다른 업무예요"]);
    expect([toChoices({ choices: ["하나", "하나"] }), toChoices({}), toChoices({ choices: ["1", "2", "3", "4", "5"] })]).toEqual([undefined, undefined, undefined]);
  });
});

describe("위키와 견주기", () => {
  it("방법만 견주고, 이번에 맞춘 줄을 찾는다. 번호만 밀린 줄은 바뀐 줄로 치지 않는다", () => {
    expect(methodOf(BODY)).toBe("- **할 일**: 잔치\n\n## 1단계. 준비\n\n1. 선물을 산다\n2. 라벨을 붙인다");
    const guide = "- **할 일**: 잔치\n\n## 1단계. 준비\n\n1. 11시에 출발한다\n2. 초코파이를 산다\n3. 라벨을 붙인다";
    const { fresh, gone } = changes(methodOf(BODY), guide);
    expect([[...fresh], gone]).toEqual([[4, 5], ["1. 선물을 산다"]]);
  });

  it("글이 한 글자라도 바뀌면 번호가 바뀐다", () => {
    const page = { title: "가", summary: "나", body: BODY };
    expect(revOf(page)).toMatch(/^[0-9a-f]{16}$/);
    expect(revOf({ ...page })).toBe(revOf(page));
    expect(new Set([page, { ...page, body: `${BODY} ` }, { ...page, title: "나", summary: "가" }].map(revOf)).size).toBe(3);
  });
});

describe("저장된 가이드", () => {
  const from = { kind: "wiki" as const, label: "위키 · 생신 잔치", id: "party" };
  const old = { do: [{ text: "11시에 출발", from: { kind: "me" as const, label: "이번 업무에만", id: "once" } }, { text: "1. 의자\n   - 40개", from }], dont: [], ref: [{ text: "- 자료", from }], files: [{ name: "가.pdf", size: 1, from: "직접 올림" }] };

  it("예전 모양도 글자를 잃지 않고 읽고, 그대로 돌려보내면 새 모양으로 저장된다", () => {
    const now = { text: "- 11시에 출발\n\n1. 의자\n   - 40개\n\n- 자료", page: { slug: "party", title: "생신 잔치" }, files: old.files };
    expect(readGuide(old)).toEqual(now);
    expect(GuideInput.parse(old)).toEqual(now);
    const full = { ...now, page: { ...now.page, rev: REV }, fresh: [0], recorded: true };
    expect(GuideInput.parse(full)).toEqual(full);
    expect(readGuide(undefined)).toEqual({ text: "", files: [] });
  });

  it("마친 뒤에 한 번만 기록을 묻는다", () => {
    const guide = { text: "글", files: [] };
    expect([toRecord(guide, false), toRecord(guide, true), toRecord({ ...guide, recorded: true }, true), toRecord({ text: "", files: [] }, true)]).toEqual([false, true, false, false]);
  });
});

it("지침은 docs/WIKI_STYLE.md에서 그대로 온다. 코드 묶음 안의 제목에서 끊지 않고, 제목이 없어지면 멈춘다", () => {
  expect(WIKI_STYLE).toContain("## 페이지 틀");
  expect(WIKI_STYLE).toContain("## 1단계. 명사형 제목");
  expect(WIKI_STYLE).not.toContain("## 업무 가이드");
  expect(GUIDE_STYLE).toContain("같은 업무인지 먼저 가른다");
  expect(GUIDE_STYLE).toContain("## 업무 가이드");
  expect(pick("## 가\n```\n## 안\n```\n끝\n### 작은\n## 나", ["가"])).toBe("## 가\n```\n## 안\n```\n끝\n### 작은");
  expect(() => pick("## 가", ["나"])).toThrow("나");
});
