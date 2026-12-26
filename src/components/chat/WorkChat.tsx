"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, BookOpen, BookPlus, Check, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { Button, IconButton, listClass, Pill, smallClass } from "@/components/ui";
import { aboutOf, canAdd, CHAT_LEVELS, toDraft, type ChatSeen, type Draft } from "@/lib/chat";
import { fmt } from "@/lib/date";
import { utcToKst } from "@/lib/kst";
import { isKept, slugOf, type WikiDraft } from "@/lib/wikiDraft";
import * as actions from "@/lib/api";
import { useWikiPages } from "@/components/workspace/hooks";
import { refresh, useWiki } from "@/components/workspace/store";
import { commandOf, type Space, type WorkSession } from "@/lib/workChat";
import { adds, reason } from "@/modules/study/client";
import { plain } from "@/modules/study/logic";
import { Answer } from "./Answer";
import { Composer } from "./Composer";
import { Choices, WikiPart } from "./WikiPart";
import { useSessions, useTalk, type Pick, type Shown } from "./useWorkChat";

/* 보던 대화. 창을 닫았다 열거나 새로 고쳐도 그 대화로 돌아온다. 공부는 처음에 바로 물을 수 있게 새 대화로 연다 */
type View = { at: "list" } | { at: "talk"; id: string | null; key: number };
const viewKey = (space: Space) => `newb.chat.at.${space}`;
function savedView(space: Space): View {
  let id: string | null = null;
  try {
    id = localStorage.getItem(viewKey(space));
  } catch {}
  return id || space === "study" ? { at: "talk", id, key: 0 } : { at: "list" };
}

/** 이 서버의 Claude Code 세션을 골라 이어 가거나 새로 연다. seen: 공부 화면에서 지금 보는 문제나 노트 */
export function WorkChat({ space, seen, title, phone, onClose }: { space: Space; seen: ChatSeen | null; title: string; phone: boolean; onClose: () => void }) {
  const [view, setView] = useState(() => savedView(space));
  const go = (v: View) => {
    try {
      if (v.at === "talk" && v.id) localStorage.setItem(viewKey(space), v.id);
      else localStorage.removeItem(viewKey(space));
    } catch {}
    setView(v);
  };
  const open = (id: string | null) => go({ at: "talk", id, key: Date.now() });
  const close = (
    <IconButton label="닫기" onClick={onClose} className="-mr-2">
      <X />
    </IconButton>
  );
  if (view.at === "list") return <Sessions space={space} title={title} close={close} onOpen={open} />;
  return <Talk key={view.key} space={space} seen={seen} title={title} id={view.id} phone={phone} close={close} onLeave={phone ? onClose : undefined} onBack={() => go({ at: "list" })} onNew={() => open(null)} onId={(id) => go({ ...view, id })} />;
}

const heading = "min-w-0 flex-1 truncate font-serif text-[20px] leading-snug font-medium";

function Sessions({ space, title, close, onOpen }: { space: Space; title: string; close: React.ReactNode; onOpen: (id: string | null) => void }) {
  const { list, error, load, del } = useSessions(space);
  const [asking, setAsking] = useState<string | null>(null);
  const day = (s: WorkSession) => fmt(utcToKst(s.at.replace("T", " ").slice(0, 19))!.replace(" ", "T"), "M/d (EEE) HH:mm");
  return (
    <>
      <header className="flex items-center gap-1 pb-3">
        <h2 id={title} className={heading}>
          Claude
        </h2>
        <Button size="sm" variant="primary" autoFocus data-autofocus onClick={() => onOpen(null)}>
          <Plus /> 새 대화
        </Button>
        {close}
      </header>
      <div className="-mx-5 min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-1">
        {error && (
          <div role="alert" className="mb-3 flex flex-wrap items-center gap-2 text-danger">
            <span>{error}</span>
            <Button size="sm" onClick={() => void load()}>
              다시 불러오기
            </Button>
          </div>
        )}
        {!list && !error && <p className="text-muted">대화를 불러오는 중…</p>}
        {list?.length === 0 && <p className="text-muted">아직 대화가 없어요</p>}
        {!!list?.length && (
          <ul aria-label="대화 목록" className={listClass}>
            {list.map((s) => (
              <li key={s.id} className="flex items-center gap-1 pr-1.5">
                {asking === s.id ? (
                  <div className="flex min-h-14 flex-1 flex-wrap items-center gap-2 py-2 pl-4">
                    <span className="min-w-0 flex-1">이 대화를 지울까요?</span>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        setAsking(null);
                        void del(s.id);
                      }}
                    >
                      지우기
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>
                      취소
                    </Button>
                  </div>
                ) : (
                  <>
                    <button type="button" onClick={() => onOpen(s.id)} className="min-h-14 min-w-0 flex-1 py-2.5 pl-4 text-left">
                      <span className="line-clamp-2 leading-snug">{s.title || "이름 없는 대화"}</span>
                      <span className={`${smallClass} mt-0.5 flex items-center gap-2 tabular`}>
                        {day(s)}
                        {s.state === "open" && <Pill>사용 중</Pill>}
                        {s.state === "answering" && <Pill tone="accent">답하는 중</Pill>}
                      </span>
                    </button>
                    {!s.state && (
                      <IconButton label={`${s.title || "대화"} 지우기`} onClick={() => setAsking(s.id)}>
                        <Trash2 />
                      </IconButton>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

const INTRO: Partial<Record<Space, string>> = {
  work: "newb-newb 폴더와 위키를 읽고 답해요. 위키를 고쳐 달라고 하면 초안을 보여 주고, 확정을 눌러야 들어가요.",
  study: "무엇이든 물어보세요. 문제나 노트를 연 채로 물으면 같이 봐요.",
};

function Talk({ space, seen, title, id, phone, close, onLeave, onBack, onNew, onId }: { space: Space; seen: ChatSeen | null; title: string; id: string | null; phone: boolean; close: React.ReactNode; onLeave?: () => void; onBack: () => void; onNew: () => void; onId: (id: string) => void }) {
  const chat = useTalk(space, id, onId);
  const [draft, setDraft] = useState("");
  /** 같이 보지 않겠다고 뺀 것의 번호 */
  const [without, setWithout] = useState<string | null>(null);
  const [pick, setPick] = useState<Pick>({});
  const shared = space === "study" && seen && aboutOf(seen) !== without ? seen : null;
  const pages = useWikiPages();
  const path = usePathname();
  /** 업무 화면에서 보고 있는 위키 글 */
  const page = space === "work" ? pages.find((p) => path === `/wiki/${p.slug}`) : undefined;
  const box = useRef<HTMLDivElement>(null);
  /** 맨 아래를 보고 있을 때만 새 글을 따라 내려간다 */
  const following = useRef(true);
  const { messages } = chat;
  const count = messages.length;
  const last = messages.at(-1);
  useLayoutEffect(() => {
    following.current = true;
  }, [count]);
  useLayoutEffect(() => {
    if (following.current) box.current!.scrollTop = box.current!.scrollHeight;
  }, [count, chat.answering, chat.doing, chat.error, chat.waiting]);
  useLayoutEffect(() => {
    // 초안은 길다. 답의 처음부터 읽게 한다
    const el = box.current!;
    const said = last?.guide && el.querySelector<HTMLElement>("[data-last]");
    if (!said) return;
    following.current = false;
    el.scrollTop += said.getBoundingClientRect().top - el.getBoundingClientRect().top - 8;
  }, [count, last?.guide]);
  const busy = chat.answering !== null;
  const ask = (text: string, now: Pick) => {
    if (busy || chat.waiting) return;
    if (commandOf(text) === "clear") return onNew();
    setPick(now);
    chat.ask(text, now, { seen: shared, page: page?.slug });
  };
  const before = messages.at(-2);
  /** 지금 보는 것을 놓고 물은 마지막 답은 바로 넣을 수 있다 */
  const fits = shared && canAdd(shared) && !busy && last?.role === "assistant" && !last.draft && before?.seen?.about === aboutOf(shared);

  return (
    <>
      <header className="flex items-center gap-1 pb-2">
        <IconButton label="대화 목록" onClick={onBack} className="-ml-2">
          <ArrowLeft />
        </IconButton>
        <h2 id={title} className={heading}>
          {id ? (chat.talk?.title || "대화") : "새 대화"}
        </h2>
        {space === "study" && !!chat.tokens && <Used tokens={chat.tokens} />}
        {count > 0 && (
          <IconButton label="새 대화" title="새 대화" onClick={onNew}>
            <Plus />
          </IconButton>
        )}
        {close}
      </header>
      <div
        ref={box}
        role="log"
        aria-label="대화"
        aria-busy={busy}
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        className="-mx-5 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-3 -outline-offset-2"
      >
        {!id && !count && <p className="text-muted">{INTRO[space]}</p>}
        {chat.loading && <p className="text-muted">대화를 불러오는 중…</p>}
        {chat.talk?.cut && <p className={smallClass}>앞부분은 줄였어요</p>}
        {messages.map((m, i) => (
          <div key={i} data-last={i === count - 1 || undefined} className="flex flex-col gap-2.5">
            <Said message={m} question={messages[i - 1]} seen={seen} />
            {m.guide?.wiki && <Page wiki={m.guide.wiki} old={messages.slice(i + 1).some((n) => n.guide?.wiki && sameOf(n.guide.wiki) === sameOf(m.guide!.wiki!))} busy={busy || chat.waiting} onLeave={onLeave} />}
            {m.choices && i === count - 1 && !busy && <Choices list={m.choices} disabled={chat.waiting} onPick={(c) => ask(c, pick)} />}
          </div>
        ))}
        {fits && (
          <Button size="sm" onClick={() => ask(`이 답을 ${shared.note ? "노트" : "해설"}에 넣어 줘`, pick)} className="self-start">
            <BookPlus aria-hidden />
            {shared.note ? "노트" : "해설"}에 넣기
          </Button>
        )}
        {chat.answering && <Answer text={chat.answering} />}
        {((busy && (!chat.answering || chat.doing)) || chat.waiting) && <p className="text-muted">{chat.doing ?? "답을 쓰는 중"}</p>}
        {chat.error && (
          <div role="alert" className="flex flex-col items-start gap-2 text-[15px] text-danger">
            <p>{chat.error}</p>
            {last?.role === "user" && !busy && (
              <Button size="sm" onClick={() => ask(last.text, pick)}>
                <RotateCcw aria-hidden />
                다시 묻기
              </Button>
            )}
          </div>
        )}
      </div>
      {chat.talk?.state === "open" && <p className={`${smallClass} pt-1`}>다른 곳에서 열려 있는 대화예요. 여기서 물으면 사본으로 이어 가요.</p>}
      {page && (
        <p className={`${smallClass} mt-1 flex items-center gap-1.5`}>
          <BookOpen aria-hidden className="size-4 shrink-0" strokeWidth={1.6} />
          <span className="truncate">‘{page.title}’ 글을 같이 봐요</span>
        </p>
      )}
      {space === "study" && seen && <Together seen={seen} on={!!shared} onChange={(on) => setWithout(on ? null : aboutOf(seen))} />}
      <Composer space={space} text={draft} setText={setDraft} answering={busy} phone={phone} onAsk={ask} onStop={chat.stop} />
    </>
  );
}

/** 쌓인 대화의 양. 색이 바뀌면 새 대화로 넘어갈 때가 된 것이다 */
function Used({ tokens }: { tokens: number }) {
  const short = tokens < 10_000 ? tokens.toLocaleString() : `${(tokens / 10_000).toFixed(1).replace(".0", "")}만`;
  return (
    <p data-level={tokens > CHAT_LEVELS.red ? "red" : tokens > CHAT_LEVELS.orange ? "orange" : undefined} title="지금까지 쌓인 대화" className="chat-used">
      {short} 토큰
    </p>
  );
}

/** 지금 보는 문제나 노트를 같이 보내는지 */
function Together({ seen, on, onChange }: { seen: ChatSeen; on: boolean; onChange: (on: boolean) => void }) {
  const { name } = seen;
  const line = seen.note?.line && seen.lines.find((l) => l.id === seen.note.line);
  if (!on)
    return (
      <Button size="sm" onClick={() => onChange(true)} className="mt-1 self-start">
        <Plus aria-hidden />
        {name} 같이 보기
      </Button>
    );
  return (
    <div className="mt-1 flex items-center gap-2 rounded-xl bg-accent-soft pl-3 text-[15px]">
      <BookOpen aria-hidden className="size-4 shrink-0 text-accent-ink" strokeWidth={1.6} />
      <p role="status" className="min-w-0 flex-1 py-2 leading-snug">
        {name}를 같이 봐요
        {!canAdd(seen) && <span className="block text-[14px] text-muted">정답은 확인한 뒤에 같이 봐요</span>}
        {line && <span className="line-clamp-1 text-[14px] text-muted">누른 줄: {plain(line.text)}</span>}
      </p>
      <IconButton label={`${name} 빼기`} title={`이 ${seen.note ? "노트" : "문제"} 빼기`} onClick={() => onChange(false)}>
        <X />
      </IconButton>
    </div>
  );
}

function Said({ message: m, question, seen }: { message: Shown; question?: Shown; seen: ChatSeen | null }) {
  if (m.role === "user")
    return (
      <div className="flex flex-col items-end gap-1">
        {m.seen && <p className="text-[14px] text-muted">{m.seen.name}</p>}
        <p className="max-w-[88%] rounded-2xl bg-sunken px-4 py-2.5 whitespace-pre-wrap">{m.text}</p>
      </div>
    );
  // 물을 때 보던 것. 다시 연 대화면 지금 같은 것을 보고 있을 때만 넣을 자리를 안다
  const mark = question?.seen;
  const at = question?.at ?? (seen && mark?.about === aboutOf(seen) ? seen : undefined);
  return (
    <div className="flex flex-col gap-2">
      {m.text && <Answer text={m.text} />}
      {m.draft && mark && (at ? <Preview draft={toDraft(m.draft, mark, at)} /> : <p className={smallClass}>{mark.name}를 열면 넣을 글이 다시 보여요</p>)}
    </div>
  );
}

/** 같은 글의 초안인지. 새 글은 이름으로 가른다 */
const sameOf = (w: WikiDraft) => w.slug ?? `새 글 ${w.title}`;

/** 위키 초안과 확정. 넣은 것인지는 지금 위키와 견주어 안다. old: 뒤에 같은 글의 초안이 또 있다 */
function Page({ wiki, old, busy, onLeave }: { wiki: WikiDraft; old: boolean; busy: boolean; onLeave?: () => void }) {
  const pages = useWikiPages();
  const comments = useWiki().comments;
  const [doing, setDoing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const slug = slugOf(wiki);
  const kept = isKept(wiki, pages.find((p) => p.slug === slug), comments.filter((c) => c.slug === slug));
  const run = async (act: () => Promise<string | null>) => {
    setDoing(true);
    setError(null);
    try {
      setError(await act());
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "하지 못했어요. 다시 눌러 주세요.");
    }
    setDoing(false);
  };
  const keep = async () => {
    const done = await actions.keepWiki(wiki);
    return done.ok ? null : done.error;
  };
  const undo = async () => ((await actions.undoWikiKeep(wiki.id)) ? null : "그 뒤에 위키가 또 바뀌어서 되돌리지 못했어요.");
  const failed = error && (
    <p role="alert" className="text-[15px] text-danger">
      {error}
    </p>
  );
  if (kept)
    return (
      <section aria-label="위키에 넣은 글" className="flex flex-col gap-2 rounded-2xl border border-line-strong p-4">
        <p role="status" className="flex items-center gap-1.5 text-[15px] text-ok">
          <Check aria-hidden className="size-4 shrink-0" strokeWidth={1.8} />
          위키 ‘{wiki.title}’에 넣었어요
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/wiki/${slug}`} onClick={onLeave} className="text-[15px] text-accent-ink underline underline-offset-4">
            글 보기
          </Link>
          <Button size="sm" variant="ghost" disabled={busy || doing} onClick={() => void run(undo)}>
            <RotateCcw aria-hidden />
            되돌리기
          </Button>
        </div>
        {failed}
      </section>
    );
  if (old) return <p className={smallClass}>‘{wiki.title}’ 이전 초안</p>;
  return (
    <WikiPart wiki={wiki} open>
      {/* 글이 길어도 확정이 늘 보이게 아래에 붙어 있는다 */}
      <div className="sticky -bottom-3 -mx-4 -mb-4 flex flex-col items-start gap-2 rounded-b-2xl bg-surface px-4 pt-2 pb-4">
        {failed}
        <Button variant="primary" disabled={busy || doing} onClick={() => void run(keep)}>
          {doing ? "넣는 중" : "확정"}
        </Button>
      </div>
    </WikiPart>
  );
}

/** 노트나 해설에 넣을 글의 미리보기. 눌러야 저장된다 */
function Preview({ draft }: { draft: Draft }) {
  const [state, setState] = useState<"saving" | "saved" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const put = async () => {
    setState("saving");
    const failed = await adds.create(draft.to, { id: draft.id, line: draft.line, text: draft.text }).then(() => null, reason);
    setError(failed);
    setState(failed ? null : "saved");
  };
  return (
    <section aria-label="넣을 글 미리보기" className="flex flex-col gap-2.5 rounded-2xl border border-line-strong p-4">
      <p className="text-[14px] leading-snug text-muted">
        {draft.name}, {draft.line ? `‘${plain(draft.line.text)}’ 아래` : "맨 끝"}
      </p>
      <p className="whitespace-pre-line">{draft.text}</p>
      {error && (
        <p role="alert" className="text-[15px] text-danger">
          {error}
        </p>
      )}
      {state === "saved" ? (
        <p role="status" className="flex items-center gap-1.5 text-[15px] text-ok">
          <Check aria-hidden className="size-4" strokeWidth={1.8} />
          넣었어요
        </p>
      ) : (
        <Button variant="primary" disabled={state === "saving"} onClick={() => void put()} className="self-start">
          넣기
        </Button>
      )}
    </section>
  );
}
