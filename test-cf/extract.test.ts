import { expect, it } from "vitest";
import { strToU8 } from "fflate";
import { checkFile, extract, MAX_FILE_BYTES, MAX_TEXT_CHARS, type TextFileType } from "@/lib/extract";
import { bomb, cp949, docx, hwp, hwpBomb, hwpParagraphs, hwpx, pptx, xlsx, zip } from "./files";

/** 형식별 자세한 글자 모양(표·탭·줄바꿈)은 test/extract.test.ts. 여기서는 브라우저로 옮기며 더한 것을 본다 */

it.each<[TextFileType, Uint8Array, string]>([
  ["docx", docx("법인카드 사용 규정", "1회 50만원 &amp; 품의"), "법인카드 사용 규정\n1회 50만원 & 품의"],
  ["xlsx", xlsx(), "## 경비\n접대비 | 100000"],
  ["pptx", pptx(), "## 슬라이드 1\n분기 보고"],
  ["hwpx", hwpx(), "주간보고 양식"],
  ["hwp", hwp(hwpParagraphs("접대비 1인당 10만원", "둘째 문단")), "접대비 1인당 10만원\n둘째 문단"],
  ["hwp", hwp(hwpParagraphs("압축 안 함"), 0), "압축 안 함"],
  ["text", strToU8("﻿메모\r\n둘째"), "메모\n둘째"],
  ["text", cp949(), "안녕"],
  ["text", new Uint8Array([0xff, 0xfe, ...Buffer.from("유니코드", "utf16le")]), "유니코드"],
])("%s에서 글자를 뽑는다", (type, bytes, text) => {
  expect(extract(type, bytes)).toEqual({ text, total: text.length });
});

it.each<[string, TextFileType, () => Uint8Array, string]>([
  ["깨진 zip", "docx", () => new Uint8Array([1, 2, 3]), "깨졌거나"],
  ["중간에 잘린 zip", "docx", () => docx("글자").slice(0, 60), "깨졌거나"],
  ["다른 형식의 zip", "xlsx", () => docx("글자"), "깨졌거나"],
  ["암호 걸린 docx(OLE)", "docx", () => hwp(hwpParagraphs("x")), "암호가 걸렸거나"],
  ["글자 없는 docx", "docx", () => docx(""), "글자가 없어요"],
  ["깨진 hwp", "hwp", () => new Uint8Array(600), "깨졌거나"],
  ["암호 걸린 hwp", "hwp", () => hwp(hwpParagraphs("x"), 3), "암호"],
  ["배포용 hwp", "hwp", () => hwp(hwpParagraphs("x"), 5), "배포용"],
  ["이름만 txt인 파일", "text", () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 13]), "깨졌거나"],
  ["zip 폭탄", "docx", bomb, "너무 커서"],
  ["hwp 폭탄", "hwp", hwpBomb, "너무 커서"],
])("%s: 까닭을 알린다", (_, type, bytes, reason) => {
  expect(() => extract(type, bytes())).toThrow(reason);
});

it("필요 없는 큰 조각(그림·동영상)은 풀지 않아 그대로 읽는다", () => {
  const file = zip({ "word/document.xml": "<w:p><w:t>본문</w:t></w:p>", "word/media/video.mp4": new Uint8Array(210 * 1024 * 1024) });
  expect(extract("docx", file).text).toBe("본문");
});

it("30만 자까지는 그대로, 넘으면 앞부분과 잘랐다는 표시", () => {
  const exact = "가".repeat(MAX_TEXT_CHARS);
  expect(extract("text", strToU8(exact)).text).toBe(exact);
  const { text, total } = extract("text", strToU8(`${exact.slice(1)}😀나머지`));
  expect(total).toBe(MAX_TEXT_CHARS + 4);
  // 이모지는 두 칸이라 경계에 걸리면 통째로 뺀다
  expect(text).toBe(`${exact.slice(1)}\n\n(글자가 많아 여기까지만 저장함. 전체 300,004자 중 앞 300,000자)`);
});

it.each([
  ["규정.pdf", 10, "PDF는 아직"], ["사진.JPG", 10, "이미지는 아직"], ["옛날.doc", 10, "docx로 저장"], ["설치.exe", 10, "지원하지 않는"], ["이름없음", 10, "지원하지 않는"],
  ["x.constructor", 10, "지원하지 않는"], ["큰.docx", MAX_FILE_BYTES + 1, "최대 30MB"],
])("%s (%i바이트)은 올리지 않는다", (name, size, reason) => {
  expect(() => checkFile({ name, size })).toThrow(reason);
});

it("올릴 수 있는 파일", () => {
  expect(checkFile({ name: "보고.최종.DOCX", size: MAX_FILE_BYTES })).toBe("docx");
  expect(checkFile({ name: "메모.md", size: 1 })).toBe("text");
});
