/**
 * 한국어를 두 글자씩 잘라 찾는다. 책을 넣는 도구(tools/study/build-books.mjs)와 찾는 쪽(search.ts)이 함께 쓴다 —
 * 자르는 규칙을 바꾸면 찾기 표를 다시 만들어 넣어야 한다.
 *
 * SQLite의 찾기 표(FTS5)는 띄어쓰기로만 낱말을 나눠 "사정은"에서 "사정"을 찾지 못하고, 세 글자 방식(trigram)은 두 글자 말을 찾지 못한다.
 * 그래서 "사정은" → "사정 정은"으로 잘라 넣고, "사정"은 그 조각이 이어진 자리로 찾는다.
 */

const RUNS = /[가-힣]+|[a-z0-9]+|[一-鿿]+/g;
const LATIN = /^[a-z0-9]/;

const normal = (text: string) => text.normalize("NFC").toLowerCase();
const cut = (run: string) => (LATIN.test(run) || run.length < 3 ? [run] : Array.from({ length: run.length - 1 }, (_, i) => run.slice(i, i + 2)));

/** 낱말 안에서만 자른다 */
export const pieces = (text: string) => (normal(text).match(RUNS) ?? []).flatMap(cut).join(" ");

/** 띄어 쓴 낱말도 붙여서 자른다: "자산 조사"를 "자산조사"로 찾게 */
export const joinedPieces = (text: string) => pieces(text.replace(/(?<=[가-힣])[ ·ㆍ‧]+(?=[가-힣])/g, ""));

/** 말끝. 떼고 두 글자 이상 남을 때만 뗀다 */
const ENDINGS =
  /(?:이란|란|이라는|라는|이라고|라고|인가요|인가|인지|이에요|예요|이야|하는|하기|하고|하면|하려면|할|한다|했던|되는|되면|된다|되나요|하나요|에서는|에서의|에서|에게는|에게|으로는|으로|로는|까지|부터|이랑|랑|처럼|보다|마다|들은|들이|들을|들의|들|은|는|을|를|이|가|의|에|로|와|과|도|만)$/;
/** 낱말의 끝 글자이기도 한 말끝 (전문가, 정의, 정도, 효과). 떼지 않은 말로도 찾는다 */
const MAYBE = /[이가의도로과란들할]$/;
/** 어느 쪽에나 있거나 묻는 말일 뿐인 것 */
const ASKING =
  /^(?:뭐.?|뭔|뭔가|무엇|무엇인지|무슨|무슨뜻|왜|어떤|어떻게|어느|언제|누가|누구|얼마|얼마나|몇|좀|더|그리고|그럼|또는|및|등|수|때|것|거|게|건|점|중|말|뜻|이유|방법|내용|설명|설명해|설명해줘|알려줘|알려|정리|정리해|정리해줘|비교|비교해줘|대해|대해서|대한|관한|관련|관련된|있는|있어|있나|있나요|없는|같은|다른|달라|다른지|다르지|다른가|아니|이거|그거|책|책에|쪽|나오|나와|해줘|줘|해당|되|하|차이|차이점)$/;

const strip = (word: string) => {
  const stem = word.replace(ENDINGS, "");
  return stem.length < 2 ? word : stem;
};

const phrase = (run: string) => `"${cut(run).join(" ")}"`;

/** 물은 말 → FTS5에 물을 식. 찾을 말이 없으면 빈 글. 칸: title 그 쪽의 제목, body 나머지 글, place 앞쪽에서 이어지는 제목, joined 띄어쓰기를 없앤 모든 글 */
export function matchQuery(question: string): string {
  const found = new Set<string>();
  const add = (run: string) => {
    found.add(`{title body place} : ${phrase(run)}`);
    if (run.length > 3 && !LATIN.test(run)) found.add(`joined : ${phrase(run)}`);
  };
  // "제14조", "5대"는 숫자와 붙은 글자까지 한 덩어리로
  const rest = normal(question).replace(/(제?)(\d+)([가-힣])[가-힣]*/g, (_, first: string, number: string, unit: string) => {
    found.add(`{title body place} : "${[first, number, unit].join(" ").trim()}"*`);
    return " ";
  });
  let before = "";
  for (const run of rest.match(RUNS) ?? []) {
    if (LATIN.test(run)) {
      add(run);
      before = "";
      continue;
    }
    // 말끝은 두 번까지 뗀다 (조사가 겹친 "단계에서는")
    const once = strip(run);
    const stem = strip(once);
    if ([run, once, stem].some((w) => ASKING.test(w))) {
      before = "";
      continue;
    }
    if (stem.length > 1) add(stem);
    if (once !== stem && MAYBE.test(once)) add(once);
    else if (once === stem && run !== stem && run.length === stem.length + 1 && MAYBE.test(run)) add(run);
    // "자산 조사" → 자산조사도
    if (before) found.add(`joined : ${phrase(before + stem)}`);
    // 붙여 쓴 긴 말이 책에는 나뉘어 있을 때: 세 글자씩도 찾는다
    if (stem.length > 4) for (let i = 0; i + 3 <= stem.length; i++) found.add(`{title body place} : ${phrase(stem.slice(i, i + 3))}`);
    before = stem;
  }
  return [...found].slice(0, 60).join(" OR ");
}
