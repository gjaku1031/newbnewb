import { WikiRoute } from "@/components/wiki/WikiRoute";

export const metadata = { title: "위키 · newb" };

/** 문서 주소는 빌드 때 모르므로 껍데기 하나(/wiki/_)만 만든다. 모든 문서 주소가 이 파일을 받는다 (src/worker/pages.ts) */
export const generateStaticParams = () => [{ slug: "_" }];
export const dynamicParams = false;

export default function WikiDetailPage() {
  return <WikiRoute />;
}
