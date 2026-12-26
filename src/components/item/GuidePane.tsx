"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { X } from "lucide-react";
import { readGuide, toRecord, type Guide, type StoredGuide } from "@/lib/guide";
import { changes, methodOf, revOf, type GuideDraft, type KeptWiki, type TalkTask } from "@/lib/wikiDraft";
import * as actions from "@/lib/api";
import { checkFile, type Extracted, type TextFileType } from "@/lib/extract";
import { Markdown } from "@/lib/markdown";
import { extractFile } from "@/components/wiki/extractFile";
import { toast } from "@/components/Toast";
import { Button, IconButton, smallClass } from "@/components/ui";
import { useWikiPages, useSources } from "@/components/workspace/hooks";
import { newClientId, refresh } from "@/components/workspace/store";
import { GuideChat, savedTalk } from "./GuideChat";

/** 고른 문서. 글자는 업무를 저장할 때 위키의 올린 문서로 넣는다 */
export type NewFile = { sourceId: string; name: string; fileType: TextFileType; doc: Extracted };
export interface GuideState {
  guide: Guide;
  added: NewFile[];
}
export const startGuide = (guide?: StoredGuide): GuideState => ({ guide: readGuide(guide), added: [] });
/** 저장할 가이드. 담긴 것이 없으면 없는 것 */
export const filledGuide = (g: Guide): Guide | undefined => (g.text || g.files.length ? g : undefined);

/** 업무를 저장한 뒤에 고른 문서를 넣는다 */
export async function afterSave({ guide, added }: GuideState) {
  if (!added.length) return;
  try {
    for (const { sourceId, name, fileType, doc } of added)
      if (guide.files.some((f) => f.sourceId === sourceId)) await actions.addSource({ id: sourceId, title: name.replace(/\.[^.]+$/, "").slice(0, 255) || name, type: "guideline", fileType, total: doc.total, keepOnly: true }, doc.text);
    await refresh();
  } catch (error) {
    console.error("[guide] 문서 넣기 실패", error);
    toast("업무는 저장했지만 문서를 넣지 못했어요");
  }
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : "하지 못했어요. 다시 눌러 주세요.");
const sizeOf = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))}KB` : `${(n / 1e6).toFixed(1)}MB`);

const MAKE = "이 업무의 가이드를 만들어 주세요.";
const REFIT = "위키 글이 바뀌었어요. 이번에 정한 것은 그대로 두고, 가이드를 지금 위키에 맞춰 주세요.";
const RECORD = "업무를 마쳤어요. 이번에 정한 것을 위키의 회차별 기록에 남겨 주세요.";

/** 업무 창 오른쪽의 업무 가이드. 읽기만 된다. 채팅으로 위키의 방법을 이번 업무에 맞게 채우고, '확정'한 것이 여기에 보인다 */
export function GuidePane({
  itemId,
  task,
  state,
  onChange,
  onKeep,
}: {
  itemId?: string;
  task: Pick<TalkTask, "title" | "detail" | "start" | "end" | "done">;
  state: GuideState;
  onChange: (fn: (s: GuideState) => GuideState) => void;
  /** 있는 업무면 확정한 가이드를 바로 저장한다. 확정하면 대화가 끝나므로 창을 그냥 닫아도 남아야 한다 */
  onKeep?: (guide: Guide) => void;
}) {
  const { guide, added } = state;
  const title = task.title.trim();
  const pages = useWikiPages();
  const sources = useSources();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  /** 대화가 보이는지. 한 번 열면 가이드를 보는 동안에도 대화를 놓지 않는다 */
  const [asking, setAsking] = useState(false);
  const [opened, setOpened] = useState(false);
  /** 버튼으로 시작한 첫마디. 새로 만들 때마다 한 번 보낸다 */
  const [say, setSay] = useState<{ text: string } | null>(null);
  /** 방금 확정한 것. 되돌리면 위키와 가이드가 함께 돌아간다 */
  const [kept, setKept] = useState<{ wiki?: KeptWiki; before: Guide } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController>(null);
  useEffect(() => {
    const controller = new AbortController();
    abort.current = controller;
    return () => controller.abort();
  }, []);

  const has = !!guide.text;
  const page = guide.page && pages.find((p) => p.slug === guide.page!.slug);
  const record = toRecord(guide, !!task.done);
  const stale = has && !!page && !task.done && guide.page!.rev !== revOf(page);

  const talk = (text?: string) => {
    if (text) setSay({ text });
    setOpened(true);
    setAsking(true);
  };
  /** 화면과, 있는 업무면 저장된 업무에도. 고르기만 한 문서는 아직 올리지 않았으니 업무를 저장할 때 넣는다 */
  const put = (next: Guide) => {
    onChange((s) => ({ ...s, guide: next }));
    onKeep?.({ ...next, files: next.files.filter((f) => !added.some((a) => a.sourceId === f.sourceId)) });
  };

  /** 확정했다. wiki: 위키에도 넣었으면 그 글 */
  const onKept = (draft: GuideDraft, wiki?: KeptWiki) => {
    // 가이드의 바탕: 따로 적은 글이 없으면 방금 넣은 글, 그것도 없으면 지금 바탕
    const read = draft.page && draft.page.slug !== wiki?.slug ? pages.find((p) => p.slug === draft.page!.slug) : undefined;
    const base = read ? { slug: read.slug, title: read.title, rev: draft.page!.rev, body: read.body } : wiki && (draft.guide || !has || guide.page?.slug === wiki.slug) ? { slug: wiki.slug, title: wiki.after.title, rev: revOf(wiki.after), body: wiki.after.body } : undefined;
    const text = draft.guide ?? guide.text;
    const files = sources.filter((s) => pages.find((p) => p.slug === base?.slug)?.sourceIds.includes(s.id) && !guide.files.some((f) => f.sourceId === s.id));
    setKept({ wiki, before: guide });
    setMessage("");
    put({
      ...guide,
      text,
      ...(base && { page: { slug: base.slug, title: base.title, rev: base.rev }, fresh: [...changes(methodOf(base.body), text).fresh] }),
      ...(wiki && task.done && { recorded: true }),
      files: [...guide.files, ...files.map((s) => ({ name: s.title, size: 0, sourceId: s.id, from: `위키 · ${base!.title}` }))].slice(0, 30),
    });
    setAsking(false);
    requestAnimationFrame(() => {
      box.current?.scrollTo({ top: 0 });
      box.current?.scrollIntoView({ block: "start" });
    });
  };

  const undo = async () => {
    const { wiki, before } = kept!;
    setBusy("되돌리는 중…");
    try {
      if (!wiki || (await actions.undoWikiKeep(wiki.id))) {
        put({ ...before, files: guide.files });
        setKept(null);
        setMessage(wiki ? "위키와 가이드를 되돌렸어요." : "가이드를 되돌렸어요.");
        if (wiki) void refresh();
      } else setMessage("그 뒤에 위키가 또 바뀌어서 되돌리지 못했어요.");
    } catch (error) {
      setMessage(reasonOf(error));
    }
    setBusy(null);
  };

  const upload = async (files: File[]) => {
    for (const file of files) {
      try {
        const fileType = checkFile(file);
        setMessage(`‘${file.name}’ 읽는 중…`);
        const doc = await extractFile(file, fileType, abort.current!.signal);
        const sourceId = newClientId("s");
        onChange((s) => ({ ...s, added: [...s.added, { sourceId, name: file.name, fileType, doc }], guide: { ...s.guide, files: [...s.guide.files, { name: file.name, size: file.size, sourceId, from: UPLOADED }] } }));
        setMessage("");
      } catch (error) {
        if (abort.current!.signal.aborted) return;
        setMessage(`‘${file.name}’: ${reasonOf(error)}`);
      }
    }
  };

  return (
    <>
      {opened && (
        <GuideChat
          itemId={itemId}
          task={{ ...task, id: itemId, title, page: guide.page?.slug, guide: guide.text.slice(0, 50_000) || undefined }}
          say={say}
          hidden={!asking}
          onKept={onKept}
          head={
            <Head title="채팅">
              <Button size="sm" onClick={() => setAsking(false)}>
                가이드 보기
              </Button>
            </Head>
          }
        />
      )}
      <div className={clsx("flex-wrap items-center gap-2", asking ? "hidden" : "flex")}>
        <Head title="업무 가이드">
          <Button size="sm" variant={has ? undefined : "primary"} disabled={!!busy || !title} title={title ? undefined : NO_TITLE} onClick={() => talk(has || opened || savedTalk(itemId) ? undefined : MAKE)}>
            {has ? "채팅" : "채팅으로 만들기"}
          </Button>
        </Head>
      </div>
      <div ref={box} role="region" aria-label="업무 가이드" aria-busy={!!busy} tabIndex={0} className={clsx("min-h-40 flex-1 scroll-mt-20 overflow-y-auto rounded-[14px] border border-line-strong px-4 py-3.5", asking && "hidden")}>
        <div aria-live="polite" className={clsx("flex flex-col gap-2", (busy || message || kept || record || stale || !has) && "mb-3.5")}>
          {busy && <p className={smallClass}>{busy}</p>}
          {!busy && kept && <Kept wiki={kept.wiki} onUndo={undo} />}
          {!busy && message && <p className={smallClass}>{message}</p>}
          {!busy && !message && !kept && !has && <p className={smallClass}>아직 없어요. 채팅이 위키에서 방법을 찾고, 이번에 정할 것을 물어봐요.</p>}
          {!busy && record && (
            <Ask text="마친 업무예요. 이번에 정한 것을 위키에 남길까요?">
              <Button size="sm" variant="primary" disabled={!title} onClick={() => talk(RECORD)}>
                기록하기
              </Button>
              <Button size="sm" variant="ghost" onClick={() => put({ ...guide, recorded: true })}>
                괜찮아요
              </Button>
            </Ask>
          )}
          {!busy && stale && (
            <Ask text="바탕이 된 위키 글이 바뀌었어요.">
              <Button size="sm" disabled={!title} onClick={() => talk(REFIT)}>
                다시 맞추기
              </Button>
            </Ask>
          )}
        </div>
        {has && (
          <div className="mb-3.5 text-[15px]">
            <Markdown source={guide.text} fresh={guide.fresh && new Set(guide.fresh)} part />
            {guide.page && (
              <p className="mt-2 text-[13px] text-muted">
                <Link href={`/wiki/${guide.page.slug}`} className="underline underline-offset-3 hover:text-accent-ink">
                  위키 · {page?.title ?? guide.page.title}
                </Link>
                {!!guide.fresh?.length && " · 색이 있는 줄은 이번 업무에 맞춘 곳"}
              </p>
            )}
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          {guide.files.map((f, i) => (
            <div key={f.sourceId ?? i} className="flex items-center gap-2.5 rounded-xl border border-line bg-bg py-1 pr-0.5 pl-2">
              <span className="w-11 shrink-0 rounded-[7px] bg-sunken py-1 text-center text-[12px] font-semibold">{(/\.(\w{1,4})$/.exec(f.name)?.[1] ?? "문서").toUpperCase()}</span>
              <span className="min-w-0 flex-1 text-[15px] leading-snug">
                <span className="block truncate" title={f.name}>
                  {f.name}
                </span>
                <span className="block text-[13px] text-muted">{[f.size > 0 && sizeOf(f.size), f.from].filter(Boolean).join(" · ")}</span>
              </span>
              <IconButton label={`${f.name} 빼기`} disabled={!!busy} onClick={() => onChange((s) => ({ ...s, guide: { ...s.guide, files: s.guide.files.filter((x) => x !== f) } }))}>
                <X />
              </IconButton>
            </div>
          ))}
          <Button size="sm" disabled={!!busy} onClick={() => picker.current!.click()} className="self-start">
            문서 올리기
          </Button>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            aria-label="문서 올리기"
            accept=".docx,.xlsx,.pptx,.hwp,.hwpx,.txt,.md"
            onChange={(e) => {
              const files = [...e.target.files!];
              e.target.value = "";
              void upload(files);
            }}
          />
        </div>
      </div>
    </>
  );
}

const UPLOADED = "직접 올림";
const NO_TITLE = "업무 내용을 먼저 적어 주세요";

const Head = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <>
    <h2 className="flex-1 font-serif text-[22px] font-medium whitespace-nowrap">{title}</h2>
    {children}
  </>
);

/** 물음 하나와 누를 것 */
const Ask = ({ text, children }: { text: string; children: React.ReactNode }) => (
  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line-strong py-2 pr-2 pl-3.5 text-[15px]">
    <p className="min-w-40 flex-1 leading-snug">{text}</p>
    {children}
  </div>
);

/** 확정한 것과 되돌리기 */
function Kept({ wiki, onUndo }: { wiki?: KeptWiki; onUndo: () => void }) {
  const gone = wiki?.before ? changes(wiki.before.body, wiki.after.body).gone : [];
  return (
    <div className="rounded-xl bg-accent-soft py-1.5 pr-1.5 pl-3.5 text-[15px]">
      <div className="flex min-h-9 items-center justify-between gap-2.5">
        {wiki ? (
          <p>
            <Link href={`/wiki/${wiki.slug}`} className="underline underline-offset-3 hover:text-accent-ink">
              {wiki.after.title}
            </Link>{" "}
            위키{wiki.before ? "에도 합쳤어요." : "를 새로 만들었어요."}
          </p>
        ) : (
          <p>가이드에 넣었어요.</p>
        )}
        <Button size="sm" variant="ghost" onClick={onUndo}>
          되돌리기
        </Button>
      </div>
      {gone.length > 0 && (
        <details className="pb-1.5">
          <summary className="cursor-pointer text-[14px]">바뀌거나 빠진 예전 줄 {gone.length}개</summary>
          <ul className="mt-1 flex flex-col gap-0.5 text-[14px] text-muted">
            {gone.map((l, i) => (
              <li key={i}>
                <s>{l}</s>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
