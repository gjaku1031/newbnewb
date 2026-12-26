import { strToU8, zipSync, type Zippable } from "fflate";
import { fmt } from "@/lib/date";
import { bare, linesOf, type Papers } from "@/lib/workLog";

/**
 * 업무일지 한글 파일(hwpx) 만들기. hwpx는 XML을 담은 zip이다.
 * 틀(components/worklog/form.json)은 실제로 쓰는 양식에서 뽑았고, {{이름}} 자리에 그날 내용을 넣는다.
 */
export interface Form {
  /** 본문(section0.xml), 시간별 한 줄, 문단 */
  section: string;
  row: string;
  para: { today: string; eval: string; next: string };
  files: Record<string, string>;
  /** base64 */
  bins: Record<string, string>;
  /** 기관 그림이 들어갈 자리 (bins의 이름) */
  logo: string;
}

const ENTITY: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
/** XML에 넣을 수 없는 글자(제어 문자, 짝이 깨진 이모지)는 빈칸으로 */
const xml = (s: string) => s.toWellFormed().replace(/[\u0000-\u001f\ufffe\uffff]/g, " ").replace(/[&<>]/g, (c) => ENTITY[c]);
const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
/** 시간별 표가 시작하는 줄과, 표 아래에 남는 줄 수 */
const FIRST_ROW = 5;

export function workLogFile(form: Form, { day, writer, logo, papers }: { day: string; writer: string; logo: string | null; papers: Papers }): Uint8Array {
  const count = papers.rows.length;
  // 바꿀 글에 $가 있어도 그대로 들어가게 함수로 넘긴다
  const paragraphs = (kind: keyof Form["para"], text: string) => {
    const lines = linesOf(text).map(bare).filter(Boolean);
    return (lines.length ? lines : [""]).map((l) => form.para[kind].replace("@@", () => xml(l))).join("");
  };
  const values: Record<string, string> = {
    DATE: fmt(day, "yyyy년  M월   d일   EEEE"),
    WRITER: xml(writer),
    TODAY: paragraphs("today", papers.today),
    EVAL: paragraphs("eval", papers.review),
    NEXT: paragraphs("next", papers.next),
    SPAN: String(count + 1),
    CNT: String(count + FIRST_ROW + 5),
    ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`A${i}`, String(count + FIRST_ROW + i)])),
    ROWS: papers.rows
      .map((r, i) => {
        const cell: Record<string, string> = { TIME: xml(r.time), WHAT: xml(r.text), R: String(i + FIRST_ROW) };
        return form.row.replace(/\{\{(\w+)\}\}/g, (_, k: string) => cell[k]);
      })
      .join(""),
  };
  const zip: Zippable = { mimetype: [strToU8("application/hwp+zip"), { level: 0 }] };
  for (const [name, text] of Object.entries(form.files)) zip[name] = strToU8(text);
  for (const [name, data] of Object.entries(form.bins)) zip[name] = bytes(name === form.logo && logo ? logo : data);
  zip["Contents/section0.xml"] = strToU8(form.section.replace(/\{\{(\w+)\}\}/g, (_, k: string) => values[k]));
  zip["Preview/PrvText.txt"] = strToU8(`업무일지 ${values.DATE}`);
  return zipSync(zip);
}

export function toBase64(data: Uint8Array): string {
  let text = "";
  for (let at = 0; at < data.length; at += 0x8000) text += String.fromCharCode(...data.subarray(at, at + 0x8000));
  return btoa(text);
}
