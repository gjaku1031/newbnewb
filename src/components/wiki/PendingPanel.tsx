"use client";

import Link from "next/link";
import { fmt } from "@/lib/date";
import { Group, listClass, Pill, rowClass, smallClass } from "@/components/ui";
import { pendingRevisions, useWiki } from "./store";

/** 위키 홈: 모순이 있거나 검토를 안 해서 반영하지 않은 변경과 검토 중인 변경 */
export function PendingPanel() {
  const list = pendingRevisions(useWiki()).sort((a, b) => b.at.localeCompare(a.at));
  if (list.length === 0) return null;
  return (
    <Group title={`확인 대기 ${list.length}`}>
      <ul className={listClass}>
        {list.map((r) => (
          <li key={r.id}>
            <Link href={`/wiki/${r.slug}`} className={rowClass}>
              <span className="min-w-0 flex-1">
                {r.after.title}
                <span className={`${smallClass} block tabular`}>
                  v{r.version} · {r.message} · {fmt(r.at, "M/d HH:mm")}
                </span>
              </span>
              {r.status === "reviewing" ? (
                <Pill>검토 중</Pill>
              ) : r.conflicts.length > 0 ? (
                <Pill tone="danger">모순 {r.conflicts.length}건</Pill>
              ) : (
                <Pill tone="warn">검토 안 함</Pill>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </Group>
  );
}
