"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { deleteItem, restoreItem, toggleStar, updateItem, useItem } from "@/lib/itemStore";
import { edited } from "@/lib/items";
import { goBack, isPlainClick, setSearch, useTrail } from "@/lib/trail";
import { toast } from "@/components/Toast";
import { EventWindow } from "./EventWindow";
import { TaskWindow, type NewItem } from "./TaskWindow";
import { readGuide, toRecord, type Guide } from "@/lib/guide";

const PARAM = "item";

/** 항목 링크: 다른 화면으로 넘어가지 않고 지금 화면 위에 창으로 연다 */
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
    <Link
      href={`${pathname}?${PARAM}=${encodeURIComponent(id)}`} scroll={false}
      onClick={(e) => {
        if (!isPlainClick(e)) return;
        e.preventDefault();
        openItem(id);
      }}
      className={className}
      style={style}
    >
      {children}
    </Link>
  );
}

/** 지금 화면 위에 항목 패널을 연다. 주소만 바꾸므로 서버에 묻지 않고, 뒤로 가기로 닫힌다 */
export function openItem(id: string) {
  const params = new URLSearchParams(window.location.search);
  // 이미 다른 항목이 열려 있으면 그 자리에서 바꾼다 (닫으면 항목이 아니라 화면으로)
  const opened = params.has(PARAM);
  params.set(PARAM, id);
  setSearch(params, !opened);
}

/** 주소의 ?item=… (열려 있는 항목) */
export const useOpenItem = () => useSearchParams().get(PARAM);

/** 주소에 ?item=… 이 있으면 그 항목의 창을 연다. 루트 레이아웃에 하나만 둔다 */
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
  /** 창을 열 때의 값. 다른 기기에서 바뀌어도 창에 적던 것은 그대로다 */
  const [opened, setOpened] = useState(item);
  const pathname = usePathname();
  const { from } = useTrail();
  const closing = useRef(false);

  /** 이 화면에서 열었으면 한 칸 뒤로, 주소로 바로 열었으면 주소에서 항목만 뺀다 */
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    const [before, search] = from?.split("?") ?? [];
    if (before === pathname && !new URLSearchParams(search).has(PARAM)) return goBack();
    const params = new URLSearchParams(window.location.search);
    params.delete(PARAM);
    setSearch(params);
  };

  if (!item) return null;
  const props = {
    item,
    onSave: (next: NewItem) => {
      const before = item;
      updateItem(id, (now) => edited(now, opened ?? now, next));
      // 방금 마친 업무면 이번에 정한 것을 위키에 남길지 묻는다
      if (before.status !== "done" && toRecord(readGuide(next.guide), next.status === "done")) toast("마쳤어요. 이번에 정한 것을 위키에 남길까요?", { label: "기록하기", href: `/tasks?item=${encodeURIComponent(id)}` });
      else toast("저장했어요", { label: "되돌리기", onClick: () => updateItem(id, () => before) });
      close();
    },
    onGuide: (guide: Guide) => {
      updateItem(id, (now) => ({ ...now, guide }));
      setOpened((o) => o && { ...o, guide });
    },
    onStar: () => updateItem(id, toggleStar),
    onDelete: () => {
      deleteItem(id);
      toast(`‘${item.title}’ 지움`, { label: "되돌리기", onClick: () => restoreItem(item) });
      close();
    },
    onClose: close,
    // 뒤로 가기는 주소(?item=)가 맡는다
    ownsHistory: false,
  };
  return item.kind === "event" ? <EventWindow key={id} {...props} /> : <TaskWindow key={id} {...props} />;
}
