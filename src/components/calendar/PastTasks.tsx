import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { Item } from "@/lib/types";
import { dayLabel, fmt } from "@/lib/date";
import { pastTasks } from "@/lib/items";
import { TODAY } from "@/lib/today";
import { Button, fieldClass, listClass, Pager, smallClass } from "@/components/ui";

const PER_PAGE = 8;

/** 완료 칸에서 빠진 업무. 칸반의 맨 아랫줄이고, 누르면 그 자리에서 달별로 펼친다 */
export function PastTasks({ items, onOpen }: { items: Item[]; onOpen: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);

  const total = pastTasks(items, TODAY).length;
  if (!total) return null;
  const found = pastTasks(items, TODAY, query);
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE));
  const now = Math.min(at, pages - 1);
  const shown = found.slice(now * PER_PAGE, (now + 1) * PER_PAGE);
  const months = [...new Set(shown.map((i) => i.doneOn!.slice(0, 7)))];

  return (
    <div className="col-span-full border-t border-line">
      <div className="flex justify-end p-1.5">
        <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="tabular">지난 업무 {total}개</span>
          <ChevronDown aria-hidden className={open ? "rotate-180" : undefined} />
        </Button>
      </div>
      {open && (
        <section aria-label="지난 업무" className="flex flex-col gap-4 px-3.5 pb-4">
          <input
            type="search"
            aria-label="지난 업무 찾기"
            placeholder="지난 업무 찾기"
            autoComplete="off"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setAt(0);
            }}
            className={fieldClass}
          />
          {!found.length && <p className="text-muted">찾는 업무가 없어요</p>}
          {months.map((m) => (
            <div key={m} className="flex flex-col gap-2">
              <h4 className="text-[15px] font-medium text-muted tabular">{fmt(`${m}-01`, "yyyy년 M월")}</h4>
              <ul className={listClass}>
                {shown
                  .filter((i) => i.doneOn!.startsWith(m))
                  .map((i) => (
                    <li key={i.id}>
                      <button type="button" onClick={() => onOpen(i.id)} className="flex min-h-12 w-full items-center gap-3.5 px-4 py-2.5 text-left -outline-offset-2 hover:bg-sunken">
                        <span className="min-w-0 flex-1 break-words">{i.title}</span>
                        <span className={`${smallClass} shrink-0 tabular`}>{dayLabel(i.doneOn!)}</span>
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
          <Pager label="지난 업무 쪽" at={now} pages={pages} onChange={setAt} />
        </section>
      )}
    </div>
  );
}
