import type { Source } from "@/lib/types";
import { sourceTypeLabel } from "@/lib/labels";

const FILE: Record<Source["fileType"], string> = {
  pdf: "PDF",
  docx: "DOCX",
  hwp: "HWP",
  hwpx: "HWPX",
  xlsx: "XLSX",
  pptx: "PPTX",
  text: "텍스트",
  image: "이미지",
};

/** 원본 문서의 제목(저장한 글자가 있으면 내려받는 링크)과 "가이드라인 · HWP · 10/22" */
export function SourceName({ source: s, day }: { source: Source & { hasText: boolean }; day: string }) {
  return (
    <>
      {s.hasText ? (
        <a href={`/api/sources/${s.id}/text`} title="저장한 글자 내려받기" className="underline decoration-line-strong underline-offset-3 hover:decoration-ink">
          {s.title}
        </a>
      ) : (
        s.title
      )}
      <span className="block text-[14px] text-muted">
        {sourceTypeLabel[s.type]} · {FILE[s.fileType]} · {day}
      </span>
    </>
  );
}
