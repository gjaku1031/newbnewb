import { describe, expect, it } from "vitest";
import { afterBreak, eraseMark, shift, startsItem, tidy, toMarkdown, toShown, type Edit } from "@/lib/listText";

/** "|"가 커서 */
const at = (text: string): Edit => {
  const [a, b = a] = [text.indexOf("|"), text.lastIndexOf("|") - (text.indexOf("|") === text.lastIndexOf("|") ? 0 : 1)];
  return { value: text.replaceAll("|", ""), start: a, end: b };
};
const show = (e: Edit | null) => e && `${e.value.slice(0, e.start)}|${e.value.slice(e.start)}`;

describe("번호 목록", () => {
  it("단계마다 1 → a → i, ● → ○ → ■이고 네 번째부터 되풀이한다", () => {
    expect(toShown("1. 가\n   1. 나\n      1. 다\n         1. 라\n   2. 마\n2. 바")).toBe("1. 가\n   a. 나\n      i. 다\n         1. 라\n   b. 마\n2. 바");
    expect(toShown("- 가\n   - 나\n      - 다")).toBe("• 가\n   ◦ 나\n      ▪ 다");
  });
  it("저장은 표준 마크다운이고, 다시 열면 같은 모양이다", () => {
    const shown = "준비물\n1. 가\n   a. 나\n   b. 다\n2. 라\n\n• 마\n   ◦ 바";
    expect(toMarkdown(shown)).toBe("준비물\n1. 가\n   1. 나\n   2. 다\n2. 라\n\n- 마\n   - 바");
    expect(toShown(toMarkdown(shown))).toBe(shown);
  });
  it("Enter는 다음 번호를 잇고 가운데에 끼워 넣어도 다시 매긴다", () => {
    expect(show(afterBreak(at("1. 가\n|")))).toBe("1. 가\n2. |");
    expect(show(afterBreak(at("1. 가\n|나\n2. 다")))).toBe("1. 가\n2. |나\n3. 다");
    expect(show(afterBreak(at("• 가\n|")))).toBe("• 가\n• |");
    expect(afterBreak(at("그냥 글\n|"))).toBeNull();
  });
  it("빈 번호에서 Enter를 치면 한 단계 나오고, 첫 단계면 목록이 끝난다", () => {
    expect(show(afterBreak(at("1. 가\n   a. 나\n   b. \n|")))).toBe("1. 가\n   a. 나\n2. |");
    expect(show(afterBreak(at("1. 가\n2. \n|")))).toBe("1. 가\n|");
  });
  it("Tab은 딸린 줄과 함께 들이고 Shift+Tab은 내보낸다. 두 단계씩 들어가지 않는다", () => {
    expect(show(shift(at("1. 가\n2. 나|\n   a. 다\n3. 라"), 1))).toBe("1. 가\n   a. 나|\n      i. 다\n2. 라");
    expect(show(shift(at("1. 가\n   a. 나|\n      i. 다"), -1))).toBe("1. 가\n2. 나|\n   a. 다");
    expect(show(shift(at("1. 가|"), 1))).toBe("1. 가|");
    expect(shift(at("1. 가|"), -1)).toBeNull();
    expect(shift(at("그냥 글|"), 1)).toBeNull();
  });
  it("번호 바로 뒤에서 지우면 번호가 떨어진다", () => {
    expect(show(eraseMark(at("1. |가")))).toBe("|가");
    expect(show(eraseMark(at("1. 가\n   a. |나")))).toBe("1. 가\n2. |나");
    expect(eraseMark(at("1. 가|"))).toBeNull();
  });
  it("'- '를 치면 바로 점이 되고, 붙여 넣은 목록도 맞춘다", () => {
    expect(startsItem(at("- |"))).toBe(true);
    expect(startsItem(at("가 - |"))).toBe(false);
    expect(show(tidy(at("- |")))).toBe("• |");
    expect(tidy(at("1. 가\n\t1. 나|")).value).toBe("1. 가\n   a. 나");
  });
  it("보통 글은 건드리지 않는다", () => {
    for (const text of ["a. 이건 문장", "3.5배로", "끝-", "가\n   들여 쓴 글"]) expect(toShown(text)).toBe(text);
  });
});
