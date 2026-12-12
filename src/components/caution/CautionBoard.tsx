"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Plus, RotateCcw, Trash2 } from "lucide-react";
import type { Caution } from "@/lib/types";
import { dayLabel } from "@/lib/date";
import { useTags } from "@/lib/itemStore";
import { useWikiPages } from "@/components/workspace/hooks";
import { MultiDropdown } from "@/components/Dropdown";
import { Sheet } from "@/components/Sheet";
import { Button, EmptyState, fieldClass, Group, IconButton, ItemTagChip, PageBody, PageHeader, smallClass } from "@/components/ui";
import { tagOptions, wikiOptions } from "@/components/item/options";
import { addCaution, deleteCaution, isDue, reviewCaution, updateCaution, useCautions } from "@/lib/cautionStore";

const SOURCE_LABEL: Record<Caution["source"]["kind"], string> = {
  memo: "메모",
  question: "질문 기록",
  wiki: "위키",
  manual: "직접 추가",
};

function sourceHref(s: Caution["source"]) {
  if (s.kind === "memo") return "/memos";
  if (s.kind === "question" && s.id) return `/questions/${s.id}`;
  if (s.kind === "wiki" && s.id) return `/wiki/${s.id}`;
  return undefined;
}

/** 주의할 점 전체 화면 (위키 > 주의할 점) */
export function CautionBoard() {
  const list = useCautions();
  const [adding, setAdding] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [hash, setHash] = useState<string | null>(null);

  // 다른 화면에서 #c1 처럼 들어오면 그 카드로 이동·강조
  useEffect(() => {
    const read = () => setHash(window.location.hash.slice(1) || null);
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  useEffect(() => {
    if (!hash) return;
    const t = window.setTimeout(
      () => document.getElementById(hash)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" }),
      50,
    );
    return () => window.clearTimeout(t);
  }, [hash]);

  const active = list.filter((c) => !c.archived);
  const due = active.filter(isDue).sort((a, b) => a.review.nextReview.localeCompare(b.review.nextReview));
  const rest = active.filter((c) => !isDue(c)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const archived = list.filter((c) => c.archived);
  // 익힌 것으로 바로 들어오면 펼쳐서 보여준다
  const archivedOpen = showArchived || archived.some((c) => c.id === hash);

  const cards = (cautions: Caution[], isDueList = false) => (
    <ul className="flex flex-col gap-2.5">
      {cautions.map((c) => (
        <CautionCard key={c.id} c={c} due={isDueList} highlight={hash === c.id} />
      ))}
    </ul>
  );
  const Chevron = archivedOpen ? ChevronDown : ChevronRight;

  return (
    <>
      <PageHeader
        eyebrow={
          <Link href="/wiki" className="-ml-1.5 inline-flex min-h-11 items-center gap-1 rounded-[10px] px-1.5 hover:bg-sunken xl:hidden">
            <ChevronLeft aria-hidden className="size-[18px]" strokeWidth={1.6} />
            위키
          </Link>
        }
        title="주의할 점"
        actions={
          <>
            <span className={clsx(smallClass, "tabular")}>{active.length}개</span>
            <Button size="sm" variant="primary" onClick={() => setAdding(true)}>
              <Plus /> 추가
            </Button>
          </>
        }
      />
      <PageBody className="flex flex-col gap-7">
        {adding && <AddSheet onClose={() => setAdding(false)} />}
        {due.length > 0 && <Group title={`오늘 다시 볼 것 ${due.length}`}>{cards(due, true)}</Group>}
        {rest.length > 0 && <Group title={`모두 ${rest.length}`}>{cards(rest)}</Group>}
        {active.length === 0 && <EmptyState title="아직 없어요" />}
        {archived.length > 0 && (
          <section className="flex flex-col gap-2.5">
            <Button size="sm" variant="ghost" onClick={() => setShowArchived(!archivedOpen)} aria-expanded={archivedOpen} className="self-start">
              <Chevron /> 익힌 것 {archived.length}
            </Button>
            {archivedOpen && cards(archived)}
          </section>
        )}
      </PageBody>
    </>
  );
}

function CautionCard({ c, due, highlight }: { c: Caution; due?: boolean; highlight?: boolean }) {
  const tags = useTags();
  const href = sourceHref(c.source);
  const wikiPages = useWikiPages();
  const wikis = c.wikiRefs.flatMap((slug) => wikiPages.filter((p) => p.slug === slug));
  const chips = c.tags.map((t) => tags.find((x) => x.id === t)).filter((t) => t !== undefined);

  return (
    <li id={c.id} className={clsx("flex scroll-mt-24 flex-col gap-3 rounded-card border bg-surface px-5 py-4.5", highlight ? "border-accent" : "border-line")}>
      <div>
        <p className="font-semibold">{c.point}</p>
        {c.wrong && <p className="text-muted">{c.wrong}</p>}
      </div>

      {(wikis.length > 0 || chips.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-muted">
          {wikis.map((w) => (
            <Link key={w.slug} href={`/wiki/${w.slug}`} className="underline underline-offset-3 hover:text-ink">
              {w.title}
            </Link>
          ))}
          {chips.map((t) => (
            <ItemTagChip key={t.id} label={t.label} color={t.color} />
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2.5">
        <p className={clsx(smallClass, "flex-1 max-md:basis-full")}>
          {c.by && `${c.by} · `}
          {href ? (
            <Link href={href} className="underline underline-offset-3 hover:text-ink">
              {SOURCE_LABEL[c.source.kind]}
            </Link>
          ) : (
            SOURCE_LABEL[c.source.kind]
          )}
          {` · ${dayLabel(c.createdAt)}`}
          {!c.archived && ` · ${c.review.intervalDays}일마다`}
        </p>
        {c.archived ? (
          <Button size="sm" onClick={() => updateCaution(c.id, (x) => ({ ...x, archived: false }))}>
            <RotateCcw /> 다시 알리기
          </Button>
        ) : (
          <>
            {due && (
              <Button size="sm" onClick={() => reviewCaution(c.id)}>
                <Check /> 다시 봤어요
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => updateCaution(c.id, (x) => ({ ...x, archived: true }))}>
              익혔어요
            </Button>
          </>
        )}
        <IconButton label="삭제" onClick={() => deleteCaution(c.id)} className="-mr-2">
          <Trash2 />
        </IconButton>
      </div>
    </li>
  );
}

function AddSheet({ onClose }: { onClose: () => void }) {
  const tags = useTags();
  const wikiPages = useWikiPages();
  const [point, setPoint] = useState("");
  const [wrong, setWrong] = useState("");
  const [by, setBy] = useState("");
  const [wikiRefs, setWikiRefs] = useState<string[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const flip = (id: string) => (list: string[]) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const count = (list: string[]) => (list.length ? `${list.length}개` : "없음");

  const save = () => {
    if (!point.trim()) return;
    addCaution({
      point: point.trim(),
      wrong: wrong.trim() || undefined,
      by: by.trim() || undefined,
      source: { kind: "manual" },
      wikiRefs,
      tags: tagIds,
    });
    onClose();
  };

  return (
    <Sheet title="주의할 점 추가" onClose={onClose}>
      <div className="flex flex-col gap-2.5">
        <input data-autofocus aria-label="주의할 점" value={point} onChange={(e) => setPoint(e.target.value)} placeholder="주의할 점" className={fieldClass} />
        <textarea
          aria-label="무엇이 문제였는지"
          value={wrong}
          onChange={(e) => setWrong(e.target.value)}
          placeholder="무엇이 문제였는지"
          rows={2}
          className={clsx(fieldClass, "resize-y")}
        />
        <input aria-label="누가 알려줬는지 (직책)" value={by} onChange={(e) => setBy(e.target.value)} placeholder="직책 (팀장님·선임님)" className={fieldClass} />
        <div className="flex items-center justify-between gap-3">
          관련 위키
          <MultiDropdown label="관련 위키" options={wikiOptions(wikiPages)} values={wikiRefs} onToggle={(slug) => setWikiRefs(flip(slug))}>
            {count(wikiRefs)}
          </MultiDropdown>
        </div>
        <div className="flex items-center justify-between gap-3">
          태그
          <MultiDropdown label="태그" options={tagOptions(tags)} values={tagIds} onToggle={(id) => setTagIds(flip(id))}>
            {count(tagIds)}
          </MultiDropdown>
        </div>
        <div className="flex justify-end gap-2.5">
          <Button variant="ghost" onClick={onClose}>
            취소
          </Button>
          <Button variant="primary" onClick={save} disabled={!point.trim()}>
            저장
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
