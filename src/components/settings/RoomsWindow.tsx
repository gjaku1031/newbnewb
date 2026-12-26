"use client";

import { useState } from "react";
import clsx from "clsx";
import { X } from "lucide-react";
import { fmt } from "@/lib/date";
import { setRoom, syncRooms, useKakao, useRooms } from "@/lib/kakaoStore";
import type { Room } from "@/lib/kakaoTypes";
import { TODAY } from "@/lib/today";
import { Window } from "@/components/item/parts";
import { Button, fieldClass, IconButton, Pager, Pill, smallClass } from "@/components/ui";

/** 한 쪽에 보이는 방의 수 */
const PER_PAGE = 8;

/** 채팅방 관리: 카톡 방을 가져와 등록하고 뺀다 */
export function RoomsWindow({ onClose }: { onClose: () => void }) {
  const rooms = useRooms();
  const { syncedAt } = useKakao();
  /** 창을 열 때 등록해 둔 방. 맨 앞에 두고, 누른 줄이 자리를 옮기지 않게 창을 닫을 때까지 이 순서를 지킨다 */
  const [before] = useState(() => new Map(rooms.filter((r) => r.registered).map((r) => [r.id, !!r.readDaily])));
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);

  const rank = (r: Room) => (before.has(r.id) ? 0 : r.fresh ? 1 : 2);
  const found = rooms.filter((r) => r.name.includes(query.trim())).sort((a, b) => rank(a) - rank(b));
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE));
  const now = Math.min(at, pages - 1);
  const last = syncedAt && `${syncedAt.slice(0, 10) === TODAY ? "오늘" : fmt(syncedAt, "M/d")} ${syncedAt.slice(11, 16)} 동기화`;

  return (
    <Window label="채팅방 관리" onClose={onClose}>
      {/* 쪽을 넘기거나 찾아도 창의 크기가 바뀌지 않게 높이를 정해 둔다 */}
      <div className="flex h-[min(760px,calc(100dvh-var(--kb)-env(safe-area-inset-top)-26px))] flex-col gap-3 p-5 pb-[max(20px,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 font-serif text-[22px] font-medium">채팅방 관리</h2>
          <Button
            size="sm"
            disabled={syncing}
            onClick={async () => {
              setSyncing(true);
              setMessage(await syncRooms());
              setSyncing(false);
            }}
          >
            {syncing ? "동기화 중…" : "동기화"}
          </Button>
          <IconButton label="닫기" onClick={onClose} className="-mr-2">
            <X />
          </IconButton>
        </div>
        <span role="status" className={smallClass}>
          {syncing ? "Beeper에서 방을 가져오는 중…" : [last, message].filter(Boolean).join(" · ")}
        </span>
        <input
          type="search"
          aria-label="채팅방 찾기"
          placeholder="채팅방 찾기"
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          className={fieldClass}
        />
        <div key={now} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
            {found.length === 0 && <p className="px-5 py-4 text-muted">{rooms.length ? "찾는 방이 없어요" : "동기화를 누르면 카톡 방이 여기 보여요"}</p>}
            {found.slice(now * PER_PAGE, (now + 1) * PER_PAGE).map((r) => (
              <RoomLine key={r.id} room={r}>
                {r.registered && <Pill tone="ok">등록함</Pill>}
                {/* 잘못 빼고 다시 등록하면 '매일 읽기'도 돌아온다 */}
                <Button
                  size="sm"
                  variant={r.registered ? "ghost" : "secondary"}
                  aria-label={`${r.name} ${r.registered ? "빼기" : "등록"}`}
                  onClick={() => setRoom(r.id, r.registered ? { registered: false, readDaily: false } : { registered: true, readDaily: before.get(r.id) ?? false })}
                >
                  {r.registered ? "빼기" : "등록"}
                </Button>
              </RoomLine>
            ))}
          </div>
        </div>
        <Pager label="채팅방 목록 쪽" at={now} pages={pages} onChange={setAt} />
      </div>
    </Window>
  );
}

/** 방 하나: 이름과 종류, 오른쪽에 누를 것 */
export function RoomLine({ room, children }: { room: Room; children: React.ReactNode }) {
  return (
    <div className="flex min-h-14 items-center gap-3 px-5 py-2">
      <span className="min-w-0 flex-1 break-words">
        {room.fresh && !room.registered && <span className="mr-1.5 inline-block rounded-[7px] bg-accent-soft px-1.5 text-[13px] font-semibold text-accent-ink">새로</span>}
        {room.name}
        <span className={clsx(smallClass, "block", room.missing && "text-danger")}>{room.missing ? "카톡에서 찾을 수 없는 방이에요" : room.detail}</span>
      </span>
      {children}
    </div>
  );
}
