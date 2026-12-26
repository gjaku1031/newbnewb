"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { saidLine, type Alert, type Proposal } from "@/lib/kakaoTypes";
import type { Item } from "@/lib/types";
import { fmt } from "@/lib/date";
import { useItems } from "@/lib/itemStore";
import { acceptAlert, addNote, deleteNote, readRooms, rejectAlert, reopenAlert, seeAlerts, useAlerts, useKakao, useNotes, useRooms } from "@/lib/kakaoStore";
import { priorityLabel } from "@/lib/items";
import { TODAY } from "@/lib/today";
import { BotIcon } from "@/components/BotIcon";
import { EventWindow } from "@/components/item/EventWindow";
import { ItemLink } from "@/components/item/ItemPeek";
import { TaskWindow, type NewItem } from "@/components/item/TaskWindow";
import { toast } from "@/components/Toast";
import { Button, buttonClass, Group, listClass, PageBody, PageHeader, Pill, rowClass, smallClass } from "@/components/ui";
import { useWikiPages } from "@/components/workspace/hooks";
import { newClientId } from "@/components/workspace/store";

const day = (d: string) => fmt(d, "M/d (EEE)");
const short = (d: string) => fmt(d, "M/d");
const DONE = { task: "업무에 넣었어요", event: "일정에 넣었어요", move: "일정을 바꿨어요", wiki: "위키에 넣었어요", note: "" };

/** 카톡에서 읽은 것: 고를 것, 노트에 올린 것, 지난 것 */
export function AlertsView() {
  const alerts = useAlerts();
  const notes = useNotes();
  /** 화면을 열 때 이미 봤던 것. 그 밖의 것에는 '새로'를 붙인다 */
  const [seenBefore] = useState(() => new Set(alerts.filter((a) => a.seen).map((a) => a.id)));
  const [editing, setEditing] = useState<Alert | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const unseen = alerts.some((a) => a.proposal.kind === "note" && !a.seen);
  useEffect(() => {
    if (unseen) seeAlerts();
  }, [unseen]);

  const waiting = alerts.filter((a) => a.proposal.kind !== "note" && a.state === "new");
  const kept = alerts.filter((a) => a.proposal.kind === "note");
  const past = alerts.filter((a) => a.proposal.kind !== "note" && a.state !== "new");

  const accept = async (a: Alert, item?: Item) => {
    setBusy(a.id);
    const { error } = await acceptAlert(a.id, item);
    setBusy(null);
    toast(error ?? DONE[a.proposal.kind]);
  };

  return (
    <>
      <PageHeader title="알림" actions={<ReadNow />} />
      <PageBody className="flex max-w-[1010px] flex-col gap-7">
        <Group title="넣을까요?" right={<span className={smallClass}>{waiting.length}</span>}>
          <ul className={listClass}>
            {waiting.length === 0 && <li className={clsx(rowClass, "text-muted")}>다 확인했어요</li>}
            {waiting.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3.5 gap-y-3 px-4.5 py-3.5">
                <span className="self-start pt-0.5">
                  <BotIcon />
                </span>
                <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <b className="font-semibold">{a.proposal.title}</b>
                    <Pill tone="accent">
                      <What p={a.proposal} />
                    </Pill>
                  </span>
                  <When p={a.proposal} />
                  <q className="text-[15px] break-words whitespace-pre-wrap text-muted">{a.quote}</q>
                  <Said a={a} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="primary" disabled={!!busy} onClick={() => accept(a)}>
                    수락
                  </Button>
                  <Button
                    size="sm"
                    disabled={!!busy}
                    onClick={() => {
                      rejectAlert(a.id);
                      toast("거절했어요", { label: "되돌리기", onClick: () => reopenAlert(a.id) });
                    }}
                  >
                    거절
                  </Button>
                  {(a.proposal.kind === "task" || a.proposal.kind === "event") && (
                    <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setEditing(a)}>
                      고쳐서 넣기
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Group>

        <Group title="노트에 올린 것" right={<span className={smallClass}>{kept.length}</span>}>
          <ul className={listClass}>
            {kept.length === 0 && <li className={clsx(rowClass, "text-muted")}>없어요</li>}
            {kept.map((a) => {
              const p = a.proposal as Extract<Proposal, { kind: "note" }>;
              const on = notes.some((n) => n.id === p.noteId);
              return (
                <li key={a.id} className={rowClass}>
                  <BotIcon />
                  <span className="min-w-0 flex-1">
                    {!seenBefore.has(a.id) && <span className="mr-1.5 inline-block rounded-[7px] bg-accent-soft px-1.5 text-[13px] font-semibold text-accent-ink">새로</span>}
                    {p.title}
                    <span className="block">
                      <Said a={a} />
                    </span>
                  </span>
                  <Button
                    size="sm"
                    onClick={() => {
                      if (on) return void toast("노트를 지웠어요", { label: "되돌리기", onClick: deleteNote(p.noteId) });
                      addNote({ id: p.noteId, text: p.title, at: a.saidAt.slice(0, 10), claude: true, by: a.by, quote: a.quote });
                      toast("노트에 다시 올렸어요");
                    }}
                  >
                    {on ? "지우기" : "다시 올리기"}
                  </Button>
                </li>
              );
            })}
          </ul>
        </Group>

        {past.length > 0 && (
          <Group title="지난 알림">
            <ul className={listClass}>
              {past.map((a) => (
                <li key={a.id} className={rowClass}>
                  <span className="min-w-0 flex-1">
                    {a.proposal.title}
                    <span className={clsx(smallClass, "block")}>
                      <What p={a.proposal} /> · <Where a={a} /> · {day(a.saidAt)}
                    </span>
                  </span>
                  <span className={smallClass}>{a.state === "accepted" ? "수락함" : "거절함"}</span>
                  {a.state === "rejected" ? (
                    <Button size="sm" onClick={() => reopenAlert(a.id)}>
                      다시 보기
                    </Button>
                  ) : (
                    <Made a={a} />
                  )}
                </li>
              ))}
            </ul>
          </Group>
        )}
      </PageBody>
      {editing && (
        <EditFirst
          alert={editing}
          onClose={() => setEditing(null)}
          onSave={(item) => {
            setEditing(null);
            void accept(editing, item);
          }}
        />
      )}
    </>
  );
}

/** 어느 방에서 누가. 누구인지 몰라 방 이름을 대신 넣은 것은 한 번만 쓴다 */
const Where = ({ a }: { a: Alert }) => (
  <>
    <span className="font-medium break-words text-ink">{a.room}</span>
    {a.by !== a.room && ` · ${a.by}`}
  </>
);

const Said = ({ a }: { a: Alert }) => (
  <span className={smallClass}>
    <Where a={a} /> · {fmt(a.saidAt, "M/d (EEE) HH:mm")}
  </span>
);

function What({ p }: { p: Proposal }) {
  const page = useWikiPages().find((w) => p.kind === "wiki" && w.slug === p.slug);
  return <>{{ note: "노트", task: "업무에 넣기", event: "일정에 넣기", move: "일정 바꾸기", wiki: page ? `‘${page.title}’ 위키에 넣기` : "위키에 새 페이지로 넣기" }[p.kind]}</>;
}

function When({ p }: { p: Proposal }) {
  const items = useItems();
  if (p.kind === "task") return <span>{`${p.start ? short(p.start) : "시작날 모름"} ~ ${p.end ? short(p.end) : "끝날 모름"} · 중요도 ${priorityLabel[p.priority]}`}</span>;
  if (p.kind === "event") return <span>{[`${day(p.date)}${p.time ? ` ${p.time}` : ""}${p.endTime ? `–${p.endTime}` : ""}`, p.place].filter(Boolean).join(" · ")}</span>;
  if (p.kind !== "move") return null;
  const start = items.find((i) => i.id === p.itemId)?.start;
  if (!start) return <span className="text-danger">지운 일정이에요</span>;
  const sameDay = start.slice(0, 10) === p.date;
  return (
    <span>
      {day(start)} <s className="text-muted">{start.slice(11, 16)}</s> → <b className="font-semibold">{sameDay ? p.time : `${day(p.date)} ${p.time}`}</b>
    </span>
  );
}

/** 수락해서 생긴 것으로 가는 버튼 */
function Made({ a }: { a: Alert }) {
  const exists = useItems().some((i) => i.id === a.itemId);
  const page = useWikiPages().some((w) => w.slug === a.slug);
  const link = buttonClass({ size: "sm" });
  if (a.itemId && exists)
    return (
      <ItemLink id={a.itemId} className={link}>
        보기
      </ItemLink>
    );
  if (a.slug && page)
    return (
      <Link href={`/wiki/${a.slug}`} className={link}>
        보기
      </Link>
    );
  return null;
}

/** 고쳐서 넣기: 읽은 것으로 채운 새 업무·일정 창 */
function EditFirst({ alert: a, onSave, onClose }: { alert: Alert; onSave: (item: Item) => void; onClose: () => void }) {
  const p = a.proposal;
  const save = (item: NewItem) => onSave({ ...item, id: newClientId("n"), createdAt: TODAY });
  const description = saidLine(a);
  if (p.kind === "task")
    return <TaskWindow seed={{ item: { title: p.title, description, from: a.by, priority: p.priority, start: p.start && `${p.start}T00:00`, end: p.end && `${p.end}T23:59` } }} onSave={save} onClose={onClose} />;
  if (p.kind !== "event") return null;
  return (
    <EventWindow
      seed={{ title: p.title, description, from: a.by, location: p.place, start: `${p.date}T${p.time ?? "00:00"}`, end: p.endTime ? `${p.date}T${p.endTime}` : null, allDay: p.time ? undefined : true }}
      onSave={save}
      onClose={onClose}
    />
  );
}

/** 마지막으로 읽은 때와 '지금 읽기'. 매일 읽을 방이 없으면 보이지 않는다 (방은 설정에서 고른다) */
function ReadNow() {
  const kakao = useKakao();
  const rooms = useRooms().filter((r) => r.readDaily);
  const [asking, setAsking] = useState(false);
  const busy = asking || kakao.reading;
  const read = kakao.readAt && `${kakao.readAt.slice(0, 10) === TODAY ? "오늘" : short(kakao.readAt)} ${kakao.readAt.slice(11, 16)}에 새 글 ${kakao.readCount ?? 0}개 읽음`;
  if (!rooms.length) return null;
  return (
    <>
      <span role="status" className={clsx(smallClass, "min-w-0", kakao.readError && !busy && "text-danger")}>
        {busy ? "카톡을 읽는 중…" : (kakao.readError ?? [rooms.map((r) => r.name).join(", "), read].filter(Boolean).join(" · "))}
      </span>
      <Button
        size="sm"
        disabled={busy}
        onClick={async () => {
          setAsking(true);
          toast(await readRooms());
          setAsking(false);
        }}
      >
        지금 읽기
      </Button>
    </>
  );
}
