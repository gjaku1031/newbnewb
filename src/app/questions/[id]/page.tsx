import { QuestionRoute } from "@/components/questions/QuestionRoute";

export const metadata = { title: "질문 기록 · newb" };

/** 질문 주소는 빌드 때 모르므로 껍데기 하나(/questions/_)만 만든다 (src/worker/pages.ts) */
export const generateStaticParams = () => [{ id: "_" }];
export const dynamicParams = false;

export default function QuestionDetailPage() {
  return <QuestionRoute />;
}
