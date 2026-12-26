import type { Metadata } from "next";
import { StudyApp } from "@/modules/study/StudyApp";

export const metadata: Metadata = { title: "공부 · newb" };

/** 공부 모듈 화면. newb의 작업공간 없이 그려진다. 옆 메뉴와 일 / 공부 전환은 같은 부품을 쓴다 */
export default function StudyPage() {
  return <StudyApp />;
}
