"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * 상세 화면 주소의 마지막 칸 (/wiki/abc → abc).
 * 이런 화면은 빌드 때 주소를 몰라 껍데기 하나(/wiki/_)를 함께 쓰므로 useParams가 아니라 실제 주소에서 읽는다.
 */
export function usePathId() {
  const last = usePathname().split("/").pop() ?? "";
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** 내용을 받은 뒤에야 아는 화면 제목 */
export function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = title;
  });
}
