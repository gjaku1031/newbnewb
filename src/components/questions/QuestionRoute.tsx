"use client";

import { useDocumentTitle, usePathId } from "@/components/usePathId";
import { useQuestion } from "@/components/workspace/hooks";
import { QuestionDetail } from "./QuestionDetail";

/** /questions/<id>. 껍데기를 함께 쓰므로 key로 질문마다 상태를 따로 둔다 */
export function QuestionRoute() {
  const id = usePathId();
  const question = useQuestion(id)?.question;
  useDocumentTitle(question ? `${question} · 질문 기록 · newb` : "질문 기록 · newb");
  return <QuestionDetail key={id} id={id} />;
}
