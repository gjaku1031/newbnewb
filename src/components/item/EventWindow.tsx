"use client";

import { useState } from "react";
import type { Item } from "@/lib/types";
import { toMarkdown, toShown } from "@/lib/listText";
import { TODAY } from "@/lib/today";
import { ListField } from "@/components/ListField";
import { Button, fieldClass, StarButton } from "@/components/ui";
import { dateClass, DeleteButton, Field, Window } from "./parts";
import type { NewItem } from "./TaskWindow";

/** 일정 창. item이 없으면 새 일정. 시각을 비우면 종일 일정 */
export function EventWindow({
  item,
  day,
  starred: initialStar = false,
  seed,
  onSave,
  onStar,
  onDelete,
  onClose,
  ownsHistory,
}: {
  item?: Item;
  day?: string;
  starred?: boolean;
  /** 새 일정 창을 미리 채울 것 */
  seed?: Partial<Item>;
  onSave: (item: NewItem) => void;
  onStar?: () => void;
  onDelete?: () => void;
  onClose: () => void;
  ownsHistory?: boolean;
}) {
  const base = item ?? seed;
  const [title, setTitle] = useState(base?.title ?? "");
  const [date, setDate] = useState(base?.start?.slice(0, 10) ?? day ?? TODAY);
  const [from, setFrom] = useState(base?.start && !base.allDay ? base.start.slice(11, 16) : "");
  const [to, setTo] = useState(base?.end && !base.allDay ? base.end.slice(11, 16) : "");
  const [place, setPlace] = useState(base?.location ?? "");
  const [detail, setDetail] = useState(() => toShown(base?.description ?? ""));
  const [newStar, setNewStar] = useState(initialStar);
  const starred = item ? !!item.starred : newStar;

  /** 여러 날 일정은 길이를 지킨다 (창에는 시작하는 날만 보인다) */
  const extra = item?.start && item.end ? daysApart(item.start, item.end) : 0;
  const lastDay = extra ? addDay(date, extra) : date;
  const problem = !to ? "" : !from ? "시작 시각도 넣어 주세요." : !extra && to <= from ? "끝 시각이 시작 시각보다 늦어야 해요." : "";
  const ready = !!title.trim() && !!date && !problem;
  const save = () => {
    if (!ready) return;
    onSave({
      ...(item ?? { kind: "event", tags: [], subItems: [], wikiRefs: [], from: seed?.from }),
      kind: "event",
      title: title.trim(),
      start: `${date}T${from || "00:00"}`,
      end: from ? (to ? `${lastDay}T${to}` : extra ? `${lastDay}T${from}` : null) : `${lastDay}T23:59`,
      allDay: from ? undefined : true,
      location: place.trim() || undefined,
      description: toMarkdown(detail) || undefined,
      starred: starred || undefined,
    });
  };

  return (
    <Window label={item ? "일정" : "새 일정"} onClose={onClose} ownsHistory={ownsHistory}>
      <form
        className="flex flex-col gap-4 p-5 pb-[max(20px,env(safe-area-inset-bottom))] md:p-5.5"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-serif text-[22px] font-medium">{item ? "일정" : "새 일정"}</h2>
          <StarButton large on={starred} onToggle={() => (item ? onStar?.() : setNewStar(!newStar))} className="-my-1.5 -mr-2" />
        </div>
        <Field label="일정 이름">
          <input data-autofocus={item ? undefined : true} aria-label="일정 이름" value={title} maxLength={255} autoComplete="off" onChange={(e) => setTitle(e.target.value)} className={fieldClass} />
        </Field>
        <Field label="날짜">
          <input type="date" aria-label="날짜" value={date} onChange={(e) => setDate(e.target.value)} className={dateClass} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="시작 시각">
            <input type="time" aria-label="시작 시각" value={from} onChange={(e) => setFrom(e.target.value)} className={dateClass} />
          </Field>
          <Field label="끝 시각">
            <input type="time" aria-label="끝 시각" value={to} onChange={(e) => setTo(e.target.value)} className={dateClass} />
          </Field>
        </div>
        <p className="-mt-2 text-[14px] text-muted">시각을 비우면 종일 일정이에요.</p>
        {problem && (
          <p role="alert" className="-mt-2 text-[15px] text-danger">
            {problem}
          </p>
        )}
        <Field label="장소">
          <input aria-label="장소" value={place} maxLength={255} autoComplete="off" onChange={(e) => setPlace(e.target.value)} className={fieldClass} />
        </Field>
        <ListField label="상세 내용" value={detail} onChange={setDetail} onSubmit={save} rows={5} placeholder="무슨 이야기를 하는지, 누가 오는지, 무엇을 챙겨야 하는지." />
        <div className="flex items-center justify-end gap-2.5">
          {onDelete && <DeleteButton onDelete={onDelete} />}
          <Button onClick={onClose}>취소</Button>
          <Button type="submit" variant="primary" disabled={!ready}>
            {item ? "저장" : "만들기"}
          </Button>
        </div>
      </form>
    </Window>
  );
}

const utc = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const daysApart = (a: string, b: string) => Math.round((utc(b) - utc(a)) / 86_400_000);
const addDay = (day: string, n: number) => new Date(utc(day) + n * 86_400_000).toISOString().slice(0, 10);
