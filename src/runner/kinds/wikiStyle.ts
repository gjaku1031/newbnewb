import doc from "../../../docs/WIKI_STYLE.md?raw";

/**
 * 위키를 쓰는 지침(docs/WIKI_STYLE.md)에서 글쓰기에 드는 부분. 사본을 두지 않고 묶을 때 그대로 넣는다.
 * 지침을 고치면 실행기와 채팅 서버를 다시 설치해야 반영된다.
 */
export function pick(md: string, names: string[]): string {
  const lines = md.split("\n");
  let code = false;
  const heads = lines.flatMap((line, at) => {
    if (line.startsWith("```")) code = !code;
    const m = code ? null : /^(#{2,3}) (.+)$/.exec(line);
    return m ? [{ at, level: m[1].length, name: m[2] }] : [];
  });
  return names
    .map((name) => {
      const head = heads.find((h) => h.name === name || h.name.startsWith(`${name} `));
      if (!head) throw new Error(`docs/WIKI_STYLE.md에 "${name}"이라는 제목이 없음`);
      const end = heads.find((h) => h.at > head.at && h.level <= head.level)?.at;
      return lines.slice(head.at, end).join("\n").trim();
    })
    .join("\n\n");
}

/** 메모와 카톡에서 위키에 한 줄을 더할 때. 본문은 고치지 않으므로 어디에 무엇을 더할지만 정한다 */
export const LINE_STYLE = `위키에 한 줄을 더하는 기준:
- 이름이 비슷하다고 같은 업무가 아니다(노래 교실 모금회와 음식 교실 모금회). 그 페이지와 같은 업무일 때만 그 페이지에 더한다. 다르거나 모르겠으면 slug를 null로 두고 구분되는 말을 붙인 업무 이름을 제목으로 쓴다. 나뉜 글을 합치기는 쉽지만 섞인 글을 가르기는 어렵다.
- 그날 한 번만 맞는 것(이번 출발 시각)은 위키에 넣지 않는다.
- 할 때마다 바뀔 수 있는 값(선물, 업체)은 언제 것인지 함께 적는다. 규칙처럼 쓰지 않는다.
- 사람은 직책으로 쓰고, 비밀번호와 개인의 이름은 쓰지 않는다.`;

export const WIKI_STYLE = `<글쓰기_지침>
${pick(doc, ["독자", "일반화", "페이지 틀", "확인할 것", "표", "상자"])}

## 앱에서 지킬 것

- 마크다운: 소제목은 "## "만, 번호 목록은 "1. ", 점 목록은 "- ", 한 단계 들여쓰기는 빈칸 3개. 다른 문서로 가는 링크는 [[slug]].
- 도식은 만들지 않는다. 링크할 문서가 위키에 없으면 링크하지 않고 이 페이지에 적는다.
- 사람 이름은 직책으로 바꾼다. 비밀번호와 개인의 이름은 쓰지 않는다.
- 자료에 없는 내용은 지어내지 않는다. 일을 마치는 데 꼭 필요한데 없는 것만 "확인할 것"에 적는다.
</글쓰기_지침>`;

/** 업무 가이드의 채팅에서: 위키를 쓰는 법에 가이드를 쓰는 법을 더한다 */
export const GUIDE_STYLE = `${WIKI_STYLE}

<가이드_지침>
${pick(doc, ["업무 가이드"])}
</가이드_지침>`;
