"use client";

import { useState } from "react";
import { setRoom, useRooms } from "@/lib/kakaoStore";
import { Button } from "@/components/ui";
import { RoomLine, RoomsWindow } from "./RoomsWindow";
import { SettingsSection } from "./Section";

/** 등록한 카톡 채팅방: 보고를 보내고 매일 읽을 방. 등록하지 않은 방에는 보내지도 읽지도 않는다 */
export function RoomSettings() {
  const registered = useRooms().filter((r) => r.registered);
  const [managing, setManaging] = useState(false);

  return (
    <>
      <SettingsSection
        id="rooms"
        title={`등록한 채팅방 ${registered.length || ""}`}
        right={
          <Button size="sm" onClick={() => setManaging(true)}>
            채팅방 관리
          </Button>
        }
      >
        {registered.length === 0 && <p className="px-5 py-4 text-muted">아직 등록한 방이 없어요</p>}
        {registered.map((r) => (
          <RoomLine key={r.id} room={r}>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[15px]">
              <input type="checkbox" checked={!!r.readDaily} onChange={(e) => setRoom(r.id, { registered: true, readDaily: e.target.checked })} className="size-5 accent-accent" />
              매일 읽기
            </label>
          </RoomLine>
        ))}
      </SettingsSection>
      {managing && <RoomsWindow onClose={() => setManaging(false)} />}
    </>
  );
}
