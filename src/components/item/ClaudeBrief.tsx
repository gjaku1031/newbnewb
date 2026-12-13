"use client";

import Link from "next/link";
import type { Caution } from "@/lib/types";
import { Card, dotsClass, Group, smallClass } from "@/components/ui";
import { CopyButton } from "@/components/CopyButton";
import { useWikiPages } from "@/components/workspace/hooks";
import { EditableText } from "./fields";

/**
 * 할 일의 Claude 작업 지침 (편집 가능).
 * 앱에서는 지침만 써 두고, 실제 작업·결과물·따라읽기는 Claude Desktop 채팅에 출력된다.
 * Claude는 MCP get_task_brief 로 이 지침과 관련 위키를 가져간다.
 */
export function ClaudeBrief({
  itemId,
  brief,
  guidelines,
  cautions,
  onSave,
}: {
  itemId: string;
  brief?: string;
  guidelines: string[];
  cautions: Caution[];
  onSave: (brief: string | undefined) => void;
}) {
  const startPrompt = `newb 항목 ${itemId} 지침대로 작업해줘. 작성하면서 어디를 왜 이렇게 썼는지 따라읽기로 설명해줘.`;
  const wikiPages = useWikiPages();
  const wikis = guidelines.flatMap((slug) => wikiPages.filter((p) => p.slug === slug));

  return (
    <Group title="Claude 작업 지침">
      <Card className="flex flex-col gap-3 px-5 py-4.5">
        <EditableText label="Claude 작업 지침" value={brief} placeholder="아직 지침이 없어요" lines={2} boxed onSave={(v) => onSave(v || undefined)} />
        {brief && (
          <>
            {wikis.length > 0 && (
              <div>
                <p className={smallClass}>함께 전달되는 가이드라인</p>
                <p className="flex flex-wrap gap-x-3">
                  {wikis.map((w) => (
                    <Link key={w.slug} href={`/wiki/${w.slug}`} className="underline underline-offset-3">
                      {w.title}
                    </Link>
                  ))}
                </p>
              </div>
            )}
            {cautions.length > 0 && (
              <div>
                <p className={smallClass}>함께 전달되는 주의할 점</p>
                <ul className={dotsClass}>
                  {cautions.map((c) => (
                    <li key={c.id}>{c.point}</li>
                  ))}
                </ul>
              </div>
            )}
            <div>
              <div className="mb-1 flex items-center justify-between gap-2.5">
                <p className={smallClass}>Claude Desktop에 이렇게 말하세요</p>
                <CopyButton text={startPrompt} />
              </div>
              <p>{startPrompt}</p>
            </div>
          </>
        )}
      </Card>
    </Group>
  );
}
