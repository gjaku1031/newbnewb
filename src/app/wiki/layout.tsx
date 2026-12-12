import { WikiSidebar } from "@/components/wiki/WikiNav";

/** 위키 공통 레이아웃: 왼쪽 목차 + 본문. 목차 칸이 없는 폭에서는 화면마다 '목차' 버튼이나 검색을 둔다 */
export default function WikiLayout({ children }: LayoutProps<"/wiki">) {
  return (
    <div className="flex min-h-dvh">
      <WikiSidebar />
      <div className="max-w-[1120px] min-w-0 flex-1">{children}</div>
    </div>
  );
}
