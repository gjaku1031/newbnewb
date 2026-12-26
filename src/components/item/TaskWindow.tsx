"use client";

import { useState } from "react";
import clsx from "clsx";
import { Info } from "lucide-react";
import type { Item, ItemStatus, Points, Priority } from "@/lib/types";
import { POINTS, pointsMeaning, PRIORITIES, priorityLabel, STATUSES, statusLabel } from "@/lib/items";
import { withSubItems } from "@/lib/itemStore";
import { toMarkdown, toShown } from "@/lib/listText";
import { TODAY } from "@/lib/today";
import { ListField } from "@/components/ListField";
import { Button, fieldClass, Seg, StarButton } from "@/components/ui";
import { toRecord, type Guide } from "@/lib/guide";
import { afterSave, filledGuide, GuidePane, startGuide } from "./GuidePane";
import { dateClass, DeleteButton, Field, PairWindow } from "./parts";
import { SubItems } from "./SubItems";

export type NewItem = Omit<Item, "id" | "createdAt">;
/** 새 업무 창을 미리 채울 것 */
export type TaskSeed = { day?: string; item?: Partial<Pick<Item, "title" | "description" | "starred" | "from" | "wikiRefs" | "priority" | "start" | "end">> };

/** 날짜 하나: 고른 날이거나, '모름'이거나, 아직 정하지 않음 */
type Day = { day: string; unknown: boolean };
const dayOf = (at: string | null): Day => ({ day: at?.slice(0, 10) ?? "", unknown: at === null });

/** 업무 창. item이 없으면 새 업무. 저장을 눌러야 저장된다 (별과 채팅에서 확정한 가이드만 바로) */
export function TaskWindow({
  item,
  seed,
  onSave,
  onStar,
  onGuide,
  onDelete,
  onClose,
  ownsHistory,
}: {
  item?: Item;
  seed?: TaskSeed;
  onSave: (item: NewItem) => void;
  onStar?: () => void;
  onGuide?: (guide: Guide) => void;
  onDelete?: () => void;
  onClose: () => void;
  ownsHistory?: boolean;
}) {
  const [draft, setDraft] = useState<NewItem>(() => {
    if (item) return item;
    return { title: "", tags: [], subItems: [], wikiRefs: [], priority: "mid", start: null, end: null, ...seed?.item, kind: "task", allDay: true, status: "todo" };
  });
  const [start, setStart] = useState<Day>(() => (item ? dayOf(item.start) : seed?.item?.start !== undefined ? dayOf(seed.item.start) : { day: seed?.day ?? TODAY, unknown: false }));
  const [end, setEnd] = useState<Day>(() => (item ? dayOf(item.end) : seed?.item?.end !== undefined ? dayOf(seed.item.end) : { day: "", unknown: false }));
  const [detail, setDetail] = useState(() => toShown(draft.description ?? ""));
  const [explain, setExplain] = useState(false);
  const [guide, setGuide] = useState(() => startGuide(draft.guide));
  const [tab, setTab] = useState<0 | 1>(() => (toRecord(guide.guide, draft.status === "done") ? 1 : 0));
  const set = (part: Partial<NewItem>) => setDraft((d) => ({ ...d, ...part }));

  const backwards = !!start.day && !!end.day && end.day < start.day;
  const ready = !!draft.title.trim() && (!!start.day || start.unknown) && (!!end.day || end.unknown) && !backwards;
  const save = () => {
    if (!ready) return;
    onSave({
      ...draft,
      title: draft.title.trim(),
      start: start.day ? `${start.day}T00:00` : null,
      end: end.day ? `${end.day}T23:59` : null,
      allDay: true,
      description: toMarkdown(detail) || undefined,
      subItems: draft.subItems.filter((s) => s.title.trim()),
      // 창을 연 뒤에 누른 별을 되돌리지 않는다
      starred: item ? item.starred : draft.starred,
      guide: filledGuide(guide.guide),
    });
    void afterSave(guide);
  };
  const starred = item ? !!item.starred : !!draft.starred;

  return (
    <PairWindow
      label={item ? "업무" : "새 업무"}
      tabs={["업무", "업무 가이드"]}
      tab={tab}
      onTab={setTab}
      onClose={onClose}
      ownsHistory={ownsHistory}
      onSubmit={save}
      left={
        <>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-serif text-[22px] font-medium">{item ? "업무" : "새 업무"}</h2>
          <StarButton large on={starred} onToggle={() => (item ? onStar?.() : set({ starred: !starred }))} className="-my-1.5 -mr-2" />
        </div>
        <Field label="업무 내용">
          <input data-autofocus={item ? undefined : true} aria-label="업무 내용" value={draft.title} maxLength={255} autoComplete="off" onChange={(e) => set({ title: e.target.value })} className={fieldClass} />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <DayField label="시작날" value={start} onChange={setStart} />
          <DayField label="끝날 (마감)" value={end} onChange={setEnd} />
        </div>
        {backwards && (
          <p role="alert" className="-mt-2 text-[15px] text-danger">
            끝날이 시작날보다 빨라요.
          </p>
        )}

        <Field label="상태">
          <Seg<ItemStatus> label="상태" value={draft.status!} options={STATUSES.map((s) => [s, statusLabel[s]] as const)} onChange={(status) => set({ status })} className="w-full" />
        </Field>
        <div className="grid gap-4 md:grid-cols-[2fr_3fr] md:gap-3">
          <Field label="중요도">
            <Seg<Priority> label="중요도" value={draft.priority!} options={PRIORITIES.map((p) => [p, priorityLabel[p]] as const)} onChange={(priority) => set({ priority })} className="w-full" />
          </Field>
          <div className="relative">
            <Field
              label="스토리 포인트"
              right={
                <button type="button" aria-label="스토리 포인트 기준" aria-expanded={explain} onClick={() => setExplain(!explain)} className="relative mr-auto grid size-8 place-items-center rounded-full text-muted after:absolute after:-inset-1.5 hover:bg-sunken hover:text-ink">
                  <Info aria-hidden className="size-5" strokeWidth={1.6} />
                </button>
              }
            >
              <Seg<Points | 0> label="스토리 포인트" value={draft.points ?? 0} options={[...POINTS.map((p) => [p, p] as const), [0, "없음"] as const]} onChange={(p) => set({ points: p || undefined })} className="w-full [&_button]:px-1" />
            </Field>
            {explain && (
              <div role="note" className="absolute top-9 left-0 z-10 flex flex-col gap-1 rounded-xl bg-btn px-4 py-3 text-[15px] text-on-btn">
                {POINTS.map((p) => (
                  <div key={p}>
                    <b className="inline-block w-6 tabular">{p}</b>
                    {pointsMeaning[p]}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <ListField label="업무 상세" value={detail} onChange={setDetail} onSubmit={save} rows={5} placeholder="어떤 일인지 편하게 적어 주세요. 누가 왜 부탁했는지, 무엇을 만들어야 하는지." />
        <Field label="하위 항목">
          <SubItems list={draft.subItems} onChange={(list) => setDraft((d) => withSubItems(d as Item, list))} />
        </Field>

        <div className="flex items-center justify-end gap-2.5">
          {onDelete && <DeleteButton onDelete={onDelete} />}
          <Button onClick={onClose}>취소</Button>
          <Button type="submit" variant="primary" disabled={!ready}>
            {item ? "저장" : "만들기"}
          </Button>
        </div>
        </>
      }
      right={
        <>
          <GuidePane itemId={item?.id} task={{ title: draft.title, detail: toMarkdown(detail), start: start.day || null, end: end.day || null, done: draft.status === "done" }} state={guide} onChange={setGuide} onKeep={onGuide} />
          <Button type="submit" variant="primary" disabled={!ready} className="min-[56.25rem]:hidden">
            {item ? "저장" : "만들기"}
          </Button>
        </>
      }
    />
  );
}

/** 날짜를 넣거나 '모름'을 고른다. 모름을 다시 누르면 넣었던 날짜가 돌아온다 */
function DayField({ label, value, onChange }: { label: string; value: Day; onChange: (v: Day) => void }) {
  const [kept, setKept] = useState("");
  return (
    <Field
      label={label}
      right={
        <button
          type="button"
          aria-label={`${label.split(" ")[0]} 모름`}
          aria-pressed={value.unknown}
          onClick={() => {
            if (!value.unknown) setKept(value.day);
            onChange(value.unknown ? { day: kept, unknown: false } : { day: "", unknown: true });
          }}
          className={clsx("relative min-h-8 rounded-[9px] border px-2.5 text-[14px] after:absolute after:-inset-1.5", value.unknown ? "border-accent-ink bg-accent-soft font-semibold text-accent-ink" : "border-line-strong text-muted hover:bg-sunken")}
        >
          모름
        </button>
      }
    >
      <input type="date" aria-label={label} value={value.day} onChange={(e) => onChange({ day: e.target.value, unknown: false })} className={clsx(dateClass, value.unknown && "border-dashed text-muted")} />
    </Field>
  );
}
