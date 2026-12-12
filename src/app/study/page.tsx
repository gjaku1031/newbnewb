import type { Metadata } from "next";
import { ModeToggle } from "@/components/ModeToggle";
import { StudyApp } from "@/modules/study/StudyApp";

export const metadata: Metadata = { title: "공부 · newb" };

/** 공부 모듈 화면. newb의 메뉴와 작업공간 없이 그려진다 */
export default function StudyPage() {
  return <StudyApp corner={<ModeToggle />} />;
}
