"use client";

import { useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ChevronLeft, ChevronRight, ListPlus } from "lucide-react";
import { Button, buttonClass, Card, EmptyState, Group, listClass, PageBody, PageHeader, rowClass, smallClass, VerdictBadge } from "@/components/ui";
import { useQuestion, useWikiPages } from "@/components/workspace/hooks";
import { useItems } from "@/lib/itemStore";
import { fmt } from "@/lib/date";
import { Markdown } from "@/lib/markdown";
import { FeedbackBar } from "./FeedbackBar";
import { MissingItemCard } from "./MissingItemCard";
import { ItemLink, openItem } from "@/components/item/ItemPeek";
import { NewItemDialog } from "@/components/item/NewItemDialog";
import { SaveAsCaution } from "@/components/caution/SaveAsCaution";

export function QuestionDetail({ id }: { id: string }) {
  const q = useQuestion(id);
  const items = useItems();
  const wikiPages = useWikiPages();
  const [creating, setCreating] = useState(false);
  if (!q)
    return (
      <>
        <PageHeader title="질문 기록" />
        <PageBody>
          <EmptyState title="없는 질문 기록이에요">
            <Link href="/questions" className="underline underline-offset-3">
              모두 보기
            </Link>
          </EmptyState>
        </PageBody>
      </>
    );

  const quest = q.itemId ? items.find((i) => i.id === q.itemId) : undefined;
  const openMissing = q.missing.filter((m) => !m.done).length;

  return (
    <PageBody className="pt-1 md:pt-6 lg:pt-8">
      <div className="mb-4 flex min-h-11 items-center text-[15px] text-muted">
        <Link href="/questions" className="-ml-1.5 inline-flex min-h-11 items-center gap-1 rounded-[10px] px-1.5 hover:bg-sunken">
          <ChevronLeft aria-hidden className="size-[18px]" strokeWidth={1.6} /> 질문 기록
        </Link>
      </div>

      <div className="grid gap-x-9 gap-y-7 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
        <div className="flex min-w-0 flex-col gap-7">
          <header>
            <p className={clsx(smallClass, "tabular")}>{fmt(q.askedAt, "yyyy.M.d (E) HH:mm")}</p>
            <h1 className="mt-1 text-[24px] md:text-[28px]">{q.question}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <VerdictBadge v={q.verdict} />
              <span className={clsx(smallClass, "flex-1 tabular")}>확신도 {Math.round(q.confidence * 100)}%</span>
              <SaveAsCaution q={q} />
            </div>
          </header>

          {q.answer && (
            <Group title="답변">
              <Card className="px-5 py-4">
                <Markdown source={q.answer} />
              </Card>
            </Group>
          )}

          {q.missing.length > 0 && (
            <Group
              title={`알아올 것 · ${openMissing > 0 ? `${openMissing}개 남음` : "모두 완료"}`}
              right={
                quest ? (
                  <ItemLink id={quest.id} className={buttonClass({ size: "sm" })}>
                    연결된 항목 보기
                  </ItemLink>
                ) : (
                  <Button size="sm" onClick={() => setCreating(true)}>
                    <ListPlus /> 할 일로 등록
                  </Button>
                )
              }
            >
              {q.missing.map((m, i) => (
                <MissingItemCard key={i} questionId={q.id} item={m} index={i} />
              ))}
            </Group>
          )}

          <Group title={`근거로 쓴 위키 ${q.citations.length}`}>
            <ul className={listClass}>
              {q.citations.length === 0 && <li className={clsx(rowClass, "text-muted")}>근거로 쓴 위키가 없어요.</li>}
              {q.citations.map((c, i) => (
                <li key={i}>
                  <Link href={`/wiki/${c.wikiSlug}`} className={rowClass}>
                    <span className="min-w-0 flex-1">
                      {wikiPages.find((p) => p.slug === c.wikiSlug)?.title ?? c.wikiSlug}
                      <span className="block text-[15px] text-muted">“{c.excerpt}”</span>
                    </span>
                    <ChevronRight aria-hidden className="size-5 shrink-0 text-muted" strokeWidth={1.6} />
                  </Link>
                </li>
              ))}
            </ul>
          </Group>

          <FeedbackBar questionId={q.id} value={q.feedback} />
        </div>

        <aside className="flex flex-col gap-7">
          <Group title="Claude가 이렇게 답한 이유">
            <Card className="px-5 py-4">
              <p>{q.rationale}</p>
            </Card>
          </Group>

          {quest && (
            <Group title="연결된 항목">
              <ItemLink id={quest.id} className={clsx(rowClass, "rounded-card border border-line bg-surface")}>
                <span className="min-w-0 flex-1">
                  {quest.title}
                  <span className={clsx(smallClass, "block")}>{[quest.priority, quest.due && `마감 ${fmt(quest.due, "M월 d일")}`].filter(Boolean).join(" · ")}</span>
                </span>
              </ItemLink>
            </Group>
          )}
        </aside>
      </div>

      {creating && (
        <NewItemDialog
          title={q.question}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            openItem(id);
          }}
        />
      )}
    </PageBody>
  );
}
