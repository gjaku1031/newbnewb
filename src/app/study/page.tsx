import type { Metadata } from "next";
import { StudyHome } from "@/modules/study/StudyHome";

export const metadata: Metadata = { title: "공부 · newb" };

/** 공부 모듈 화면. newb의 메뉴와 작업공간 없이 그려진다 (WorkspaceGate) */
export default function StudyPage() {
  return <StudyHome />;
}
