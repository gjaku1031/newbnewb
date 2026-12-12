"use client";

import { useLayoutEffect } from "react";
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

/**
 * 내용을 받은 뒤에야 아는 화면 제목.
 * 눌러서 이동하면 Next가 빌드 때 정한 제목을 우리보다 늦게 써 넣을 수 있어, 이 화면에 있는 동안은 덮이면 다시 맞춘다.
 * 다음 화면의 제목까지 덮지 않도록 화면을 떠나는 순간 바로 멈춘다 (그래서 useEffect가 아니라 useLayoutEffect).
 */
export function useDocumentTitle(title: string) {
  useLayoutEffect(() => {
    const apply = () => {
      if (document.title !== title) document.title = title;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [title]);
}
