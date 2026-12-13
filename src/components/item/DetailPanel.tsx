"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Check, ChevronRight, Hourglass, RotateCcw, X } from "lucide-react";
import type { Item } from "@/lib/types";
import { displayKind, progress, type Tag } from "@/lib/items";
import { Modal } from "@/components/Sheet";
import { Button, Group, IconButton, KindTag, listClass, Note, PriorityBadge, ProgressBar, rowClass, VerdictBadge } from "@/components/ui";
import { usePhone } from "@/components/usePhone";
import { useQuestions } from "@/components/workspace/hooks";
import { CautionBox } from "@/components/caution/CautionBox";
import { cautionsFor, useCautions } from "@/lib/cautionStore";
import { ClaudeBrief } from "./ClaudeBrief";
import { DeleteButton, EditableText, ItemProperties, SubItemsEditor } from "./fields";

/**
 * 항목 상세 패널 — 조회·수정을 모두 여기서 한다 (따로 상세 화면 없음).
 * 폰은 화면 전체를 덮고, 넓은 화면은 오른쪽에 떠서 뒤 화면을 계속 쓸 수 있다.
 */
export function DetailPanel({
  item,
  tags,
  onUpdate,
  onDelete,
  onClose,
}: {
  item: Item;
  tags: Tag[];
  onUpdate: (fn: (i: Item) => Item) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const phone = usePhone();
  const kind = displayKind(item);
  const isTask = item.kind === "task";
  const pct = progress(item);
  const done = isTask && item.status === "done";
  const related = useQuestions().filter((q) => q.itemId === item.id);
  const cautions = cautionsFor(useCautions(), item);

  const body = (
    <div className="flex flex-col gap-6 px-5 pb-[max(40px,env(safe-area-inset-bottom))] md:px-8 md:pb-12">
      <header className="sticky top-0 z-10 -mr-2 flex items-center gap-2.5 bg-bg pt-[max(10px,env(safe-area-inset-top))] pb-2.5">
        <KindTag kind={kind} />
        {isTask && item.priority && <PriorityBadge p={item.priority} />}
        <IconButton label="닫기" onClick={onClose} className="ml-auto">
          <X />
        </IconButton>
      </header>

      <div>
        <EditableText
          label="제목"
          value={item.title}
          placeholder="제목 없음"
          className={clsx("font-serif text-[24px] leading-snug font-medium md:text-[26px]", done && "text-muted line-through decoration-1")}
          onSave={(v) => v && onUpdate((i) => ({ ...i, title: v }))}
        />
        {kind === "task" && pct !== null && (
          <div className="mt-1.5 flex items-center gap-2.5 text-[14px] whitespace-nowrap text-muted tabular">
            <ProgressBar value={pct} className="max-w-[260px]" />
            {item.subItems.filter((s) => s.done).length}/{item.subItems.length} · {pct}%
          </div>
        )}
      </div>

      {kind === "simple" && (
        <Button variant={done ? "secondary" : "primary"} onClick={() => onUpdate((i) => ({ ...i, status: i.status === "done" ? "todo" : "done" }))}>
          {done ? <RotateCcw /> : <Check />}
          {done ? "되돌리기" : "완료"}
        </Button>
      )}

      <CautionBox list={cautions} />
      {isTask && item.status === "waiting" && item.waitingFor && (
        <Note tone="accent" icon={Hourglass} title="알아오는 중">
          {item.waitingFor}
        </Note>
      )}

      <ItemProperties item={item} tags={tags} onUpdate={onUpdate} />

      {isTask && (
        <Group title="하위 항목">
          <SubItemsEditor item={item} onUpdate={onUpdate} />
        </Group>
      )}
      {isTask && <ClaudeBrief itemId={item.id} brief={item.brief} guidelines={item.wikiRefs} cautions={cautions} onSave={(brief) => onUpdate((i) => ({ ...i, brief }))} />}

      {related.length > 0 && (
        <Group title="관련 질문">
          <ul className={listClass}>
            {related.map((q) => (
              <li key={q.id}>
                <Link href={`/questions/${q.id}`} className={rowClass}>
                  <span className="min-w-0 flex-1">{q.question}</span>
                  <VerdictBadge v={q.verdict} />
                  <ChevronRight aria-hidden className="size-5 shrink-0 text-muted" strokeWidth={1.6} />
                </Link>
              </li>
            ))}
          </ul>
        </Group>
      )}

      <Group title="내용">
        <EditableText label="내용" lines={3} boxed value={item.description} placeholder="내용 적기" onSave={(v) => onUpdate((i) => ({ ...i, description: v || undefined }))} />
      </Group>
      <div>
        <DeleteButton onDelete={onDelete} />
      </div>
    </div>
  );

  if (phone)
    return (
      <Modal aria-label={item.title} onClose={onClose} ownsHistory={false} className="fixed inset-0 h-dvh max-h-none w-full overflow-y-auto overscroll-contain bg-bg">
        {body}
      </Modal>
    );
  return (
    <SidePanel label={item.title} onClose={onClose}>
      {body}
    </SidePanel>
  );
}

/** 넓은 화면의 오른쪽 패널. 열리면 초점이 옮겨 오고, 닫으면 열었던 자리로 돌아간다 */
function SidePanel({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panel.current!.focus({ preventScroll: true });
    return () => opener?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.matches("input, textarea");
      // 위에 시트나 드롭다운이 떠 있으면 그것부터 닫힌다
      if (e.key === "Escape" && !typing && !document.querySelector("dialog:modal")) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <aside
      ref={panel}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      className="fixed inset-y-0 right-0 z-30 w-[min(580px,calc(100vw-76px))] overflow-y-auto overscroll-contain border-l border-line-strong bg-bg outline-none"
    >
      {children}
    </aside>
  );
}
