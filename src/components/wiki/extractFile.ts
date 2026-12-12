import { ExtractError, type Extracted, type TextFileType } from "@/lib/extract";
import type { ExtractReply } from "./extract.worker";

const TIME_LIMIT_MS = 60_000;

/** 파일마다 Web Worker를 새로 띄워 글자를 뽑는다. 오래 걸리거나 메모리가 모자라 죽어도 화면은 그대로다 */
export function extractFile(file: File, fileType: TextFileType, signal: AbortSignal): Promise<Extracted> {
  return new Promise<Extracted>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL("./extract.worker.ts", import.meta.url), { type: "module" });
    const end = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
    };
    const fail = (message: string) => {
      end();
      reject(new ExtractError(message));
    };
    const cancel = () => fail("취소했어요");
    const timer = setTimeout(() => fail("읽는 데 너무 오래 걸려 멈췄어요"), TIME_LIMIT_MS);
    signal.addEventListener("abort", cancel);
    worker.onerror = () => fail("파일을 읽다가 멈췄어요");
    worker.onmessage = ({ data }: MessageEvent<ExtractReply>) => {
      if (!data.ok) return fail(data.error);
      end();
      resolve({ text: data.text, total: data.total });
    };
    worker.postMessage({ file, fileType });
  });
}
