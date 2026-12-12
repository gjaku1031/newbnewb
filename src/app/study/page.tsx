import type { Metadata, Viewport } from "next";
import { StudyApp } from "@/modules/study/StudyApp";

export const metadata: Metadata = { title: "공부 · newb" };
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAF9F5" },
    { media: "(prefers-color-scheme: dark)", color: "#262624" },
  ],
};

/** 공부 모듈 화면. newb의 메뉴와 작업공간 없이 그려진다. corner는 오른쪽 위 '일 / 공부' 토글이 들어올 자리 */
export default function StudyPage() {
  return <StudyApp corner={null} />;
}
