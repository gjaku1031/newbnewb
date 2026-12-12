import "server-only";
import { extract, type TextFileType } from "@/lib/extract";
import type { Source } from "@/lib/types";

/** 예전 서버 코드용 (F에서 지움). 글자 뽑기는 src/lib/extract.ts로 옮겼다. 읽지 못하면 null */
export async function extractText(fileType: Source["fileType"], bytes: Uint8Array): Promise<string | null> {
  if (fileType === "pdf" || fileType === "image") return null;
  try {
    return extract(fileType as TextFileType, bytes).text;
  } catch (error) {
    console.warn("[extract] 글자를 뽑지 못함", fileType, error instanceof Error ? error.message : error);
    return null;
  }
}
