/** 불러오는 동안 보여줄 뼈대. 로그인 전에도 잠깐 나오므로 메뉴나 글자는 넣지 않는다 */
export function PageSkeleton() {
  return (
    <div className="animate-pulse px-5 pt-16.5 md:px-8 md:pt-9 lg:px-12 lg:pt-10" aria-busy="true" aria-label="불러오는 중">
      <div className="h-9 w-[min(320px,70%)] rounded-xl bg-sunken md:h-11" />
      <div className="mt-4 h-5 w-[min(420px,90%)] rounded-lg bg-sunken" />
      <div className="mt-8 grid grid-cols-1 gap-7 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:gap-9">
        <div className="h-72 rounded-card bg-sunken" />
        <div className="h-48 rounded-card bg-sunken" />
      </div>
    </div>
  );
}
