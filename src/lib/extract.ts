import { Inflate, strFromU8, unzipSync } from "fflate";
import * as CFB from "cfb";
import type { Source } from "./types";

/**
 * 원본 문서에서 글자 뽑기 — 브라우저(Web Worker)에서 돈다. 서버에는 뽑은 글자만 보낸다.
 * docx·xlsx·pptx·hwpx는 zip 안의 XML, hwp(한글 97 이후 5.x)는 OLE 복합 파일 안의 압축된 레코드.
 *
 * 올린 파일은 믿을 수 없는 입력이다: 필요한 조각만 풀고, 푼 크기에 한도를 두고(압축 폭탄),
 * 시간이 너무 걸리면 부르는 쪽(extractFile.ts)이 Web Worker를 끝낸다.
 */

/** 저장하는 글자 수 한도 (D1의 값 하나는 2MB까지, 한글은 글자당 3바이트) */
export const MAX_TEXT_CHARS = 300_000;
export const MAX_FILE_BYTES = 30 * 1024 * 1024;
/** 파일 하나에서 푸는 글자 조각의 합 */
const MAX_UNZIPPED_BYTES = 200 * 1024 * 1024;

/** 화면에 그대로 보여 줄 수 있는 까닭 */
export class ExtractError extends Error {}
const BROKEN = "파일이 깨졌거나 형식이 달라 읽지 못했어요";

export type TextFileType = Exclude<Source["fileType"], "pdf" | "image">;

const TYPES: Record<string, TextFileType> = { docx: "docx", xlsx: "xlsx", pptx: "pptx", hwp: "hwp", hwpx: "hwpx", txt: "text", md: "text" };
const OLD_OFFICE: Record<string, string> = { doc: "docx", xls: "xlsx", ppt: "pptx" };

/** 고른 파일을 읽을 수 있는지 — 이름과 크기만 보고 정한다. 못 올리면 ExtractError */
export function checkFile(file: { name: string; size: number }): TextFileType {
  const ext = file.name.includes(".") ? file.name.toLowerCase().split(".").pop()! : "";
  if (ext === "pdf") throw new ExtractError("PDF는 아직 올릴 수 없어요");
  if (/^(png|jpe?g|gif|webp|heic|heif|bmp|tiff?|svg)$/.test(ext)) throw new ExtractError("이미지는 아직 올릴 수 없어요");
  if (Object.hasOwn(OLD_OFFICE, ext)) throw new ExtractError(`옛 형식이라 읽지 못해요. ${OLD_OFFICE[ext]}로 저장해서 올려 주세요`);
  if (!Object.hasOwn(TYPES, ext)) throw new ExtractError("지원하지 않는 형식이에요");
  if (file.size > MAX_FILE_BYTES) throw new ExtractError("파일이 너무 커요 (최대 30MB)");
  return TYPES[ext];
}

export interface Extracted {
  /** 저장할 글자. 한도를 넘으면 앞부분만 있고, 끝에 잘랐다는 표시가 붙는다 */
  text: string;
  /** 문서 전체의 글자 수 */
  total: number;
}

/** 글자를 뽑는다. 읽지 못하면 ExtractError */
export function extract(fileType: TextFileType, bytes: Uint8Array): Extracted {
  let raw: string;
  try {
    raw = extractRaw(fileType, bytes);
  } catch (error) {
    throw error instanceof ExtractError ? error : new ExtractError(BROKEN, { cause: error });
  }
  const tidy = raw
    .replaceAll("\u0000", "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!tidy) throw new ExtractError("글자가 없어요 (그림뿐인 문서일 수 있어요)");
  return { text: cut(tidy), total: tidy.length };
}

/** 한도를 넘으면 앞부분만. 나중에 글자만 보는 쪽(Claude, 내려받은 사람)도 잘린 걸 알 수 있게 끝에 적는다 */
function cut(text: string) {
  if (text.length <= MAX_TEXT_CHARS) return text;
  // 두 칸짜리 글자(이모지 등)의 가운데서 자르지 않는다
  const head = text.slice(0, MAX_TEXT_CHARS).replace(/[\uD800-\uDBFF]$/, "");
  return `${head}\n\n(글자가 많아 여기까지만 저장함. 전체 ${text.length.toLocaleString("en")}자 중 앞 ${MAX_TEXT_CHARS.toLocaleString("en")}자)`;
}

function extractRaw(fileType: TextFileType, bytes: Uint8Array): string {
  switch (fileType) {
    case "text":
      return plain(bytes);
    case "docx":
      return docx(open(bytes));
    case "xlsx":
      return xlsx(open(bytes));
    case "pptx":
      return pptx(open(bytes));
    case "hwpx":
      return hwpx(open(bytes));
    case "hwp":
      return hwp(bytes);
  }
}

/* ───────── 텍스트 ───────── */

/** UTF-8이 아니면 메모장이 쓰던 UTF-16·EUC-KR(CP949)로 읽어 본다. 글자가 깨진 채 저장하지 않는다 */
function plain(bytes: Uint8Array) {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : undefined;
  for (const encoding of utf16 ? [utf16] : ["utf-8", "euc-kr"]) {
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      if (!text.includes("\u0000")) return text;
    } catch {}
  }
  throw new ExtractError(BROKEN);
}

/* ───────── zip 공통 ───────── */

interface Zip {
  names: string[];
  /** 그 조각만 풀어 글자로 (없으면 "") */
  read(name: string): string;
}

/** 목록만 읽어 두고 필요한 조각만 푼다. fflate는 적힌 크기만큼만 메모리를 쓰므로 적힌 크기로 막으면 된다 */
function open(bytes: Uint8Array): Zip {
  // 암호를 건 docx·xlsx·pptx와 옛 doc·xls·ppt는 zip이 아니라 OLE 복합 파일이다
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new ExtractError("암호가 걸렸거나 옛 형식인 파일이라 읽지 못해요");
  const sizes = new Map<string, number>();
  unzipSync(bytes, { filter: (f) => (sizes.set(f.name, f.originalSize), false) });
  let left = MAX_UNZIPPED_BYTES;
  return {
    names: [...sizes.keys()],
    read(name) {
      const size = sizes.get(name);
      if (size == null) return "";
      if ((left -= size) < 0) throw new ExtractError(TOO_BIG);
      return strFromU8(unzipSync(bytes, { filter: (f) => f.name === name })[name]);
    },
  };
}

const TOO_BIG = "압축을 풀면 너무 커서 읽지 못해요 (최대 200MB)";

/* ───────── XML 공통 ───────── */

const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");

/** 이름 끝 숫자 순서로 (slide2 < slide10) */
const byNumber = (a: string, b: string) => Number(a.match(/(\d+)\D*$/)?.[1] ?? 0) - Number(b.match(/(\d+)\D*$/)?.[1] ?? 0);

/** 한 문단(<p>…</p>) 안의 글자: <t>…</t>를 잇는다. 탭·줄바꿈 표시는 글자로 바꿔 순서대로 넣는다 */
function runs(xml: string, t: string, tab: RegExp, br: RegExp) {
  return decodeXml(
    xml
      .replace(tab, `<${t}>\t</${t}>`)
      .replace(br, `<${t}>\n</${t}>`)
      .replace(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, "g"), "\u0000$1\u0000")
      .split("\u0000")
      .filter((_, i) => i % 2 === 1)
      .join(""),
  );
}

/* ───────── Word (docx) ───────── */

function docx(zip: Zip) {
  const xml = zip.read("word/document.xml");
  if (!xml) throw new ExtractError(BROKEN);
  // 표: 칸 끝·줄 끝을 표시 글자로 넣어 두었다가 " | "·줄바꿈으로
  const body = xml.replace(/<\/w:tc>/g, "<w:t>\u0001</w:t></w:tc>").replace(/<\/w:tr>/g, "<w:t>\u0002</w:t></w:tr>");
  return body
    .split(/<\/w:p>/)
    .map((p) => runs(p, "w:t", /<w:tab\/>/g, /<w:(?:br|cr)\/>/g))
    .join("\n")
    .replace(/\n*\u0001\n*/g, " | ")
    .replace(/( \| )?\u0002\n*/g, "\n");
}

/* ───────── PowerPoint (pptx) ───────── */

function pptx(zip: Zip) {
  const slides = zip.names
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .sort(byNumber);
  if (slides.length === 0) throw new ExtractError(BROKEN);
  return slides
    .map((k, i) => {
      const paras = zip.read(k)
        .split(/<\/a:p>/)
        .map((p) => runs(p, "a:t", /<a:tab\/>/g, /<a:br\/>/g).trim())
        .filter(Boolean);
      return `## 슬라이드 ${i + 1}\n${paras.join("\n")}`;
    })
    .join("\n\n");
}

/* ───────── 한글 (hwpx: zip + XML) ───────── */

function hwpx(zip: Zip) {
  const sections = zip.names
    .filter((k) => /^Contents\/section\d+\.xml$/i.test(k))
    .sort(byNumber);
  if (sections.length === 0) throw new ExtractError(BROKEN);
  return sections
    .map((k) =>
      zip.read(k)
        .replace(/<\/hp:tc>/g, "<hp:t>\u0001</hp:t></hp:tc>")
        .replace(/<\/hp:tr>/g, "<hp:t>\u0002</hp:t></hp:tr>")
        .split(/<\/hp:p>/)
        .map((p) => runs(p, "hp:t", /<hp:tab[^>]*\/>/g, /<hp:lineBreak[^>]*\/>/g))
        .join("\n")
        .replace(/\n*\u0001\n*/g, " | ")
        .replace(/( \| )?\u0002\n*/g, "\n"),
    )
    .join("\n\n");
}

/* ───────── Excel (xlsx) ───────── */

function xlsx(zip: Zip) {
  const shared = zip.read("xl/sharedStrings.xml")
    .split(/<\/si>/)
    .slice(0, -1)
    .map((si) => runs(si, "t", /$^/g, /$^/g));
  const rels = new Map(
    [...zip.read("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)].map((m) => [
      m[0].match(/Id="([^"]+)"/)?.[1],
      m[0].match(/Target="([^"]+)"/)?.[1],
    ]),
  );
  const sheets = [...zip.read("xl/workbook.xml").matchAll(/<sheet\b[^>]*>/g)].map((m) => ({
    name: decodeXml(m[0].match(/name="([^"]*)"/)?.[1] ?? "시트"),
    target: rels.get(m[0].match(/r:id="([^"]+)"/)?.[1]),
  }));
  if (sheets.length === 0) throw new ExtractError(BROKEN);

  return sheets
    .map(({ name, target }) => {
      if (!target) return "";
      const path = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
      const rows = [...zip.read(path).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)]
        .map((row) =>
          [...row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)]
            .map(([, attrs, inner = ""]) => {
              const type = attrs.match(/\bt="([^"]+)"/)?.[1];
              if (type === "inlineStr") return runs(inner, "t", /$^/g, /$^/g);
              const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
              if (v == null) return "";
              if (type === "s") return shared[Number(v)] ?? "";
              if (type === "b") return v === "1" ? "TRUE" : "FALSE";
              return decodeXml(v);
            })
            .join(" | ")
            .replace(/( \| )+$/, ""),
        )
        .filter((r) => r.replace(/[\s|]/g, ""));
      return rows.length ? `## ${name}\n${rows.join("\n")}` : "";
    })
    .filter(Boolean)
    .join("\n\n");
}

/* ───────── 한글 (hwp 5.x: OLE 복합 파일) ───────── */

/** 레코드 태그: HWPTAG_BEGIN(16) + 51 = 문단 글자 */
const HWPTAG_PARA_TEXT = 67;

function hwp(bytes: Uint8Array) {
  const cfb = CFB.read(bytes, { type: "array" });
  const head = Uint8Array.from(CFB.find(cfb, "FileHeader")?.content ?? []);
  if (head.length < 40 || !strFromU8(head.subarray(0, 17), true).startsWith("HWP Document File")) throw new ExtractError(BROKEN);
  const props = view(head).getUint32(36, true);
  if (props & 2) throw new ExtractError("암호가 걸린 문서라 읽지 못해요");
  if (props & 4) throw new ExtractError("배포용(복사 방지) 문서라 읽지 못해요");

  const sections = cfb.FullPaths.map((p, i) => ({ p, e: cfb.FileIndex[i] }))
    .filter(({ p }) => /\/BodyText\/Section\d+$/.test(p))
    .sort((a, b) => byNumber(a.p, b.p));
  if (sections.length === 0) throw new ExtractError(BROKEN);
  let left = MAX_UNZIPPED_BYTES;
  return sections
    .map(({ e }) => {
      let data = Uint8Array.from(e.content);
      if (props & 1) data = inflate(data, left);
      left -= data.length;
      return paraTexts(data).join("\n");
    })
    .join("\n\n");
}

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** 풀린 크기가 어디에도 적혀 있지 않아, 조금씩 풀면서 한도를 넘으면 멈춘다 */
function inflate(data: Uint8Array, max: number) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const stream = new Inflate((chunk) => {
    if ((size += chunk.length) > max) throw new ExtractError(TOO_BIG);
    chunks.push(chunk);
  });
  const STEP = 64 * 1024;
  for (let i = 0; i < data.length; i += STEP) stream.push(data.subarray(i, i + STEP), i + STEP >= data.length);
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** 섹션 스트림의 레코드를 따라가며 문단 글자(UTF-16LE)만 꺼낸다 */
function paraTexts(data: Uint8Array) {
  const v = view(data);
  const paras: string[] = [];
  let pos = 0;
  while (pos + 4 <= data.length) {
    const h = v.getUint32(pos, true);
    pos += 4;
    const tag = h & 0x3ff;
    let size = h >>> 20;
    if (size === 0xfff) {
      size = v.getUint32(pos, true);
      pos += 4;
    }
    if (tag === HWPTAG_PARA_TEXT) paras.push(paraText(view(data.subarray(pos, pos + size))));
    pos += size;
  }
  return paras;
}

/**
 * 문단 글자: 0~31은 제어 문자. 표·그림 같은 확장/인라인 제어는 8글자(16바이트)를 차지하고 건너뛴다.
 * 9 = 탭, 10 = 줄바꿈, 13 = 문단 끝, 24~31·0은 한 글자짜리 표시.
 */
const EIGHT_WIDE = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);

function paraText(v: DataView) {
  let s = "";
  for (let i = 0; i + 1 < v.byteLength; ) {
    const c = v.getUint16(i, true);
    if (c < 32) {
      if (c === 9) s += "\t";
      else if (c === 10) s += "\n";
      i += EIGHT_WIDE.has(c) ? 16 : 2;
      continue;
    }
    s += String.fromCharCode(c);
    i += 2;
  }
  return s;
}
