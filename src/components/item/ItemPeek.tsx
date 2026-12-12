"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { deleteItem, updateItem, useItem, useTags } from "@/lib/itemStore";
import { toast } from "@/components/Toast";
import { DetailPanel } from "./DetailPanel";

const PARAM = "item";

/** 항목 링크: 다른 화면으로 넘어가지 않고 지금 화면 위에 패널로 연다 */
export function ItemLink({
  id,
  className,
  style,
  children,
}: {
  id: string;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  return (
    <Link href={`${pathname}?${PARAM}=${encodeURIComponent(id)}`} scroll={false} className={className} style={style}>
      {children}
    </Link>
  );
}

/** 지금 화면 위에 항목 패널을 연다. 주소만 바꾸므로 서버에 묻지 않고, 뒤로 가기로 닫힌다 */
export function openItem(id: string) {
  const { pathname, search } = window.location;
  const params = new URLSearchParams(search);
  const opened = params.has(PARAM);
  params.set(PARAM, id);
  window.history[opened ? "replaceState" : "pushState"](null, "", `${pathname}?${params}`);
}

/** 주소의 ?item=… (열려 있는 항목) */
export const useOpenItem = () => useSearchParams().get(PARAM);

/** 주소에 ?item=… 이 있으면 그 항목을 사이드 패널로 보여준다. 루트 레이아웃에 하나만 둔다 */
export function ItemPeek() {
  const params = useSearchParams();
  // 주소의 ?item=… 은 브라우저에서 읽으므로 패널은 브라우저에서만 그린다 (서버 HTML과 어긋나지 않게)
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const id = params.get(PARAM);
  return mounted && id ? <Peek id={id} /> : null;
}

function Peek({ id }: { id: string }) {
  const item = useItem(id);
  const tags = useTags();
  const pathname = usePathname();
  const params = useSearchParams();

  const close = () => {
    const next = new URLSearchParams(params.toString());
    next.delete(PARAM);
    const qs = next.toString();
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
  };

  if (!item) return null;
  return (
    <DetailPanel
      key={id}
      item={item}
      tags={tags}
      onUpdate={(fn) => updateItem(id, fn)}
      onDelete={() => {
        deleteItem(id);
        toast(`‘${item.title}’ 삭제`);
        close();
      }}
      onClose={close}
    />
  );
}
