import { extract, ExtractError, type TextFileType } from "@/lib/extract";

/** 파일 하나에서 글자를 뽑고 끝난다 (extractFile.ts가 부른다). 오래 걸려도 화면은 멈추지 않는다 */
const scope = self as unknown as { postMessage(reply: ExtractReply): void };

export type ExtractReply = { ok: true; text: string; total: number } | { ok: false; error: string };

self.onmessage = async ({ data: { file, fileType } }: MessageEvent<{ file: File; fileType: TextFileType }>) => {
  try {
    scope.postMessage({ ok: true, ...extract(fileType, new Uint8Array(await file.arrayBuffer())) });
  } catch (error) {
    if (!(error instanceof ExtractError)) console.warn("[extract]", error);
    scope.postMessage({ ok: false, error: error instanceof ExtractError ? error.message : "파일을 열지 못했어요" });
  }
};
