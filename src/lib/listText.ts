/**
 * 글 쓰는 칸의 번호 목록과 점 목록. 화면 없이 글자와 커서 자리만 다룬다 (그리는 쪽: components/ListField.tsx).
 * 보일 때는 단계마다 1 → a → i, ● → ○ → ■(•◦▪)이고, 저장은 표준 마크다운(1.과 -, 한 단계 = 빈칸 3개)이다.
 */

const ITEM = /^( *)(\d+\.|(?<= )[a-z]{1,6}\.|[-*•◦▪]) (.*)$/;
const STEP = 3;
const DOTS = "•◦▪";

/** 줄 번호와, 줄 끝에서 거꾸로 센 자리. 번호 글자 수가 바뀌어도 커서가 밀리지 않는다 */
type Caret = [line: number, fromEnd: number];
export interface Edit {
  value: string;
  start: number;
  end: number;
}

const indent = (line: string) => /^ */.exec(line)![0].length;
const isNumber = (mark: string) => mark.endsWith(".");

function letters(n: number) {
  let out = "";
  for (; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(97 + ((n - 1) % 26)) + out;
  return out;
}
const ROMAN: [number, string][] = [[100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
function roman(n: number) {
  let out = "";
  for (const [value, text] of ROMAN) for (; n >= value; n -= value) out += text;
  return out;
}
const NUMBERS = [String, letters, roman];

/** 번호를 다시 매기고 들여쓰기를 단계에 맞춘다. mark: 단계(0부터)와 순서로 앞 글자를 정한다 */
function renumber(lines: string[], mark: (level: number, n: number, numbered: boolean) => string): string[] {
  let open: { indent: number; numbered: boolean; n: number }[] = [];
  return lines.map((raw) => {
    const line = raw.replace(/^[ \t]+/, (space) => space.replaceAll("\t", "   "));
    const found = ITEM.exec(line);
    if (!found) {
      // 빈 줄이나 들여 쓰지 않은 글이 나오면 목록이 끝난다
      if (!line.trim() || !indent(line)) open = [];
      return line;
    }
    const [, space, sign, text] = found;
    const numbered = isNumber(sign);
    while (open.length && open.at(-1)!.indent > space.length) open.pop();
    let level = open.at(-1);
    if (level && level.indent === space.length && level.numbered === numbered) level.n++;
    else {
      if (level && level.indent === space.length) open.pop();
      // 첫 단계의 첫 번호는 적은 숫자부터 센다 (3. 으로 시작하는 목록)
      level = { indent: space.length, numbered, n: open.length || !/\d/.test(sign) ? 1 : Number(sign.slice(0, -1)) };
      open.push(level);
    }
    const depth = open.filter((o) => o.numbered === numbered).length - 1;
    return `${" ".repeat((open.length - 1) * STEP)}${mark(depth, level.n, numbered)} ${text}`;
  });
}

/** 보이는 앞 글자. depth: 같은 종류(번호·점)로 몇 단계째인지 */
export const markOf = (depth: number, n: number, numbered: boolean) => (numbered ? `${NUMBERS[depth % 3](n)}` : DOTS[depth % 3]);
const pretty = (lines: string[]) => renumber(lines, (depth, n, numbered) => markOf(depth, n, numbered) + (numbered ? "." : ""));

/** 저장된 글 → 칸에 보일 글 */
export const toShown = (text: string) => pretty(text.split("\n")).join("\n");
/** 칸의 글 → 저장할 글 (표준 마크다운) */
export const toMarkdown = (text: string) => renumber(text.split("\n"), (_, n, numbered) => (numbered ? `${n}.` : "-")).join("\n").trim();

function caretAt(value: string, position: number): Caret {
  const lines = value.split("\n");
  let line = 0;
  while (position > lines[line].length) position -= lines[line++].length + 1;
  return [line, lines[line].length - position];
}

/** 고친 줄들을 다시 매기고 커서를 제자리에 둔다 */
function finish(lines: string[], start: Caret, end: Caret = start): Edit {
  const shown = pretty(lines);
  const place = ([line, fromEnd]: Caret) => shown.slice(0, line).reduce((sum, l) => sum + l.length + 1, 0) + Math.max(0, shown[line].length - fromEnd);
  return { value: shown.join("\n"), start: place(start), end: place(end) };
}

/** Tab / Shift+Tab: 한 단계 들이거나 내보낸다. 딸린 줄도 함께. 목록이 아니면 null */
export function shift({ value, start, end }: Edit, direction: 1 | -1): Edit | null {
  const lines = value.split("\n");
  const [from, to] = [caretAt(value, start), caretAt(value, end)];
  const first = from[0];
  if (!ITEM.test(lines[first])) return null;
  const depth = indent(lines[first]);
  if (direction < 0 && !depth) return null;
  // 윗줄보다 두 단계 깊어질 수는 없다
  const deepest = first && ITEM.test(lines[first - 1]) ? indent(lines[first - 1]) + STEP : 0;
  const by = direction > 0 ? Math.min(STEP, deepest - depth) : -Math.min(STEP, depth);
  if (direction > 0 && by <= 0) return { value, start, end };
  let last = to[0];
  while (lines[last + 1] !== undefined && ITEM.test(lines[last + 1]) && indent(lines[last + 1]) > depth) last++;
  for (let i = first; i <= last; i++) {
    // 글자 번호(a.)는 들여 쓴 줄에서만 번호로 읽히므로, 옮기는 동안은 숫자로 바꿔 둔다
    const line = lines[i].replace(/^( *)[a-z]+\. /, (all, space: string) => (ITEM.test(all) ? `${space}1. ` : all));
    lines[i] = by > 0 ? " ".repeat(by) + line : line.slice(Math.min(-by, indent(line)));
  }
  return finish(lines, from, to);
}

/**
 * 줄이 바뀐 다음에 부른다 (한글을 조합하는 중에 Enter를 쳐도 되도록 막지 않고 나중에 붙인다).
 * 윗줄이 목록이면 다음 번호를 붙이고, 빈 번호였으면 한 단계 나온다
 */
export function afterBreak({ value, start }: Edit): Edit | null {
  const lines = value.split("\n");
  const [line, fromEnd] = caretAt(value, start);
  const above = line ? ITEM.exec(lines[line - 1]) : null;
  if (!above) return null;
  const [, space, sign, text] = above;
  if (!text.trim() && !lines[line].trim()) {
    lines.splice(line - 1, 2, space.length ? `${" ".repeat(Math.max(0, space.length - STEP))}${isNumber(sign) ? "1." : "•"} ` : "");
    return finish(lines, [line - 1, 0]);
  }
  lines[line] = `${space}${sign} ${lines[line].trimStart()}`;
  return finish(lines, [line, Math.min(fromEnd, lines[line].length)]);
}

/** 붙여 넣었거나 줄 앞에 "- "나 "1. "을 막 적었으면 모양을 맞춘다 */
export const startsItem = ({ value, start }: Edit) => /^ *([-*]|\d+\.) $/.test(value.slice(0, start).split("\n").at(-1)!);
export const tidy = ({ value, start }: Edit): Edit => finish(value.split("\n"), caretAt(value, start));

/** 번호 바로 뒤에서 Backspace: 한 단계 나오고, 첫 단계면 번호를 뗀다. 아니면 null */
export function eraseMark(edit: Edit): Edit | null {
  if (edit.start !== edit.end) return null;
  const lines = edit.value.split("\n");
  const caret = caretAt(edit.value, edit.start);
  const found = ITEM.exec(lines[caret[0]]);
  if (!found || caret[1] !== found[3].length) return null;
  const out = shift(edit, -1);
  if (out) return out;
  lines[caret[0]] = found[3];
  return finish(lines, caret);
}
