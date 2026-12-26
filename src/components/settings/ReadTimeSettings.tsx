"use client";

import { useState, useTransition } from "react";
import clsx from "clsx";
import { fieldClass } from "@/components/ui";
import { mutate, refresh, useWorkspace } from "@/components/workspace/store";
import * as actions from "@/lib/api";
import { Row, SettingsSection } from "./Section";

/** '매일 읽기'를 켠 방을 몇 시부터 읽을지 */
export function ReadTimeSettings() {
  const saved = useWorkspace((s) => s.settings.readTime);
  const [time, setTime] = useState(saved);
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);

  const save = () =>
    start(async () => {
      setDone(false);
      await mutate((s) => ({ ...s, settings: { readTime: time } }), () => actions.saveSettings({ readTime: time }));
      await refresh();
      setDone(true);
    });

  return (
    <SettingsSection id="read-time" title="매일 읽는 시각">
      <Row label="이 시각이 되면 ‘매일 읽기’ 방을 읽어요" hint={pending ? "저장 중…" : done ? "저장했어요" : undefined}>
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} onBlur={() => time && time !== saved && save()} className={clsx(fieldClass, "w-auto!")} aria-label="매일 읽는 시각" />
      </Row>
    </SettingsSection>
  );
}
