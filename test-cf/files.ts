import { deflateSync, strToU8, zipSync } from "fflate";
import * as CFB from "cfb";

/** 형식마다 최소한의 실제 구조로 만든 예제 파일 */

export const zip = (files: Record<string, string | Uint8Array>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === "string" ? strToU8(v) : v])));

export const docx = (...paragraphs: string[]) =>
  zip({ "word/document.xml": `<w:document xmlns:w="w"><w:body>${paragraphs.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join("")}</w:body></w:document>` });

export const xlsx = () =>
  zip({
    "xl/workbook.xml": `<workbook><sheets><sheet name="경비" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<sst><si><t>접대비</t></si></sst>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>100000</v></c></row></sheetData></worksheet>`,
  });

export const pptx = () => zip({ "ppt/slides/slide1.xml": `<p:sld><a:p><a:r><a:t>분기 보고</a:t></a:r></a:p></p:sld>` });

export const hwpx = () => zip({ "Contents/section0.xml": `<hs:sec><hp:p><hp:run><hp:t>주간보고 양식</hp:t></hp:run></hp:p></hs:sec>` });

/** flags: 1 = 압축, 2 = 암호, 4 = 배포용 */
export function hwp(section: Uint8Array, flags = 1) {
  const header = Buffer.alloc(256);
  header.write("HWP Document File", 0, "latin1");
  header.writeUInt32LE(flags, 36);
  const doc = CFB.utils.cfb_new();
  CFB.utils.cfb_add(doc, "/FileHeader", header);
  CFB.utils.cfb_add(doc, "/BodyText/Section0", Buffer.from(flags & 1 ? deflateSync(section) : section));
  return new Uint8Array(CFB.write(doc, { type: "buffer" }) as Buffer);
}

export function hwpParagraphs(...paragraphs: string[]) {
  return Buffer.concat(
    paragraphs.map((p) => {
      const text = Buffer.from(`${p}\r`, "utf16le");
      const head = Buffer.alloc(4);
      head.writeUInt32LE((67 | (text.length << 20)) >>> 0);
      return Buffer.concat([head, text]);
    }),
  );
}

/** 작은 파일인데 풀면 210MB */
export const bomb = () => zip({ "word/document.xml": new Uint8Array(210 * 1024 * 1024) });
export const hwpBomb = () => hwp(new Uint8Array(210 * 1024 * 1024));
/** 닫히지 않은 태그가 많아 글자를 찾는 데 몇 시간이 걸리는 파일 */
export const endless = () => zip({ "word/document.xml": "<w:t>".repeat(3_000_000) });
/** "안녕"을 메모장의 예전 저장 방식(CP949)으로 */
export const cp949 = () => new Uint8Array([0xbe, 0xc8, 0xb3, 0xe7]);
