"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import clsx from "clsx";
import { Plus, RotateCcw } from "lucide-react";
import { Answer } from "@/components/chat/Answer";
import { Composer } from "@/components/chat/Composer";
import { Choices, Gone, WikiPart } from "@/components/chat/WikiPart";
import { savedPick, useTalk, type Pick } from "@/components/chat/useWorkChat";
import { usePhone } from "@/components/usePhone";
import { Button, IconButton, smallClass } from "@/components/ui";
import { useWikiPages } from "@/components/workspace/hooks";
import { refresh } from "@/components/workspace/store";
import * as actions from "@/lib/api";
import { toMarkdown, toShown } from "@/lib/listText";
import { Markdown } from "@/lib/markdown";
import { changes, methodOf, type GuideDraft, type KeptWiki, type TalkTask } from "@/lib/wikiDraft";
import { commandOf } from "@/lib/workChat";

/* 확정하지 않은 대화는 업무마다 이 기기에 남아, 창을 닫았다 열어도 이어진다 */
const keyOf = (itemId?: string) => itemId && `newb.guide.talk.${itemId}`;
export function savedTalk(itemId?: string) {
  try {
    return (itemId && localStorage.getItem(keyOf(itemId)!)) || null;
  } catch {
    return null;
  }
}
function save(itemId: string | undefined, id: string | null) {
  const key = keyOf(itemId);
  try {
    if (key && id) localStorage.setItem(key, id);
    else if (key) localStorage.removeItem(key);
  } catch {}
}

interface Props {
  itemId?: string;
  task: TalkTask;
  /** 가이드를 보는 동안에는 숨긴다. 답은 계속 받는다 */
  hidden: boolean;
  head: React.ReactNode;
  /** 버튼으로 시작한 말. 새것이 오면 한 번 보낸다 */
  say: { text: string } | null;
  /** wiki: 위키에도 넣었으면 그 글 */
  onKept: (draft: GuideDraft, wiki?: KeptWiki) => void;
}

/** 위키의 방법을 이번 업무에 맞게 채우는 대화. '확정'을 누른 초안이 그대로 가이드가 되고, 위키 초안도 있으면 함께 들어간다 */
export function GuideChat(props: Props) {
  const { itemId } = props;
  const [talk, setTalk] = useState(() => ({ id: savedTalk(itemId), key: 0 }));
  const go = (id: string | null, fresh = false) => {
    save(itemId, id);
    setTalk((t) => ({ id, key: fresh ? t.key + 1 : t.key }));
  };
  return <Talk key={talk.key} {...props} id={talk.id} onId={(id) => go(id)} onNew={() => go(null, true)} />;
}

function Talk({ task, hidden, head, say, onKept, id, onId, onNew }: Props & { id: string | null; onId: (id: string) => void; onNew: () => void }) {
  const chat = useTalk("guide", id, onId);
  const phone = usePhone();
  const [text, setText] = useState("");
  const [pick, setPick] = useState<Pick>(() => savedPick("guide"));
  const [keeping, setKeeping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  /** 맨 아래를 보고 있을 때만 새 글을 따라 내려간다 */
  const following = useRef(true);
  const { messages } = chat;
  const busy = chat.answering !== null;
  const last = messages.at(-1);
  const draft = messages.findLast((m) => m.guide)?.guide;

  const count = messages.length;
  useLayoutEffect(() => {
    const el = box.current!;
    following.current = true;
    el.scrollTop = el.scrollHeight;
    // 초안은 길다. 답의 처음부터 읽게 한다
    const said = last?.guide && el.querySelector<HTMLElement>("[data-last]");
    if (said) el.scrollTop += said.getBoundingClientRect().top - el.getBoundingClientRect().top - 8;
  }, [count, hidden, last?.guide]);
  useLayoutEffect(() => {
    if (following.current && busy) box.current!.scrollTop = box.current!.scrollHeight;
  }, [busy, chat.answering, chat.doing]);

  const ask = (said: string, now: Pick) => {
    if (busy || chat.waiting || keeping) return;
    if (commandOf(said) === "clear") return onNew();
    setPick(now);
    setError(null);
    chat.ask(said.startsWith("/") ? said : toMarkdown(said), now, { task });
  };

  // 버튼으로 시작한 말. 창을 다시 그려도 두 번 보내지 않게 보낸 것을 적어 둔다
  const sent = useRef<typeof say>(null);
  const start = useEffectEvent((text: string) => ask(text, pick));
  useEffect(() => {
    if (!say || sent.current === say) return;
    sent.current = say;
    start(say.text);
  }, [say]);

  const keep = async (d: GuideDraft) => {
    setKeeping(true);
    setError(null);
    try {
      const kept = d.wiki && (await actions.keepWiki(d.wiki));
      if (!kept || kept.ok) {
        if (kept) await refresh();
        onNew();
        return onKept(d, kept?.data);
      }
      setError(kept.error);
    } catch (e) {
      setError(e instanceof Error ? e.message : "넣지 못했어요. 다시 눌러 주세요.");
    }
    setKeeping(false);
  };

  return (
    <div role="region" aria-label="가이드 대화" className={clsx(
        // 창이 화면보다 길어도 적는 칸이 늘 보이게, 화면 높이에 맞춰 붙어 있는다
        "min-h-0 flex-1 flex-col max-[56.2rem]:h-[calc(100dvh-var(--kb,0px)-120px)] max-[56.2rem]:flex-none min-[56.25rem]:sticky min-[56.25rem]:top-5.5 min-[56.25rem]:max-h-[calc(100dvh-68px)]", hidden ? "hidden" : "flex")}>
      <div className="flex items-center gap-2">
        {head}
        {count > 0 && (
          <IconButton label="새 대화" title="새 대화" disabled={busy || keeping} onClick={onNew} className="order-1">
            <Plus />
          </IconButton>
        )}
      </div>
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
        className="-mx-2 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-2 py-3.5 -outline-offset-2"
      >
        {!id && !count && !busy && <p className="text-[15px]">고치거나 더할 것을 적어 주세요. 확정을 눌러야 들어가요.</p>}
        {chat.loading && <p className="text-muted">대화를 불러오는 중…</p>}
        {messages.map((m, i) =>
          m.role === "user" ? (
            <p key={i} className="max-w-[92%] self-end rounded-2xl bg-sunken px-4 py-2.5 text-[15px] whitespace-pre-wrap">
              {toShown(m.text)}
            </p>
          ) : (
            <div key={i} data-last={i === count - 1 || undefined} className="flex flex-col gap-2.5 text-[15px]">
              {m.text && <Answer text={m.text} />}
              {m.guide && (m.guide === draft ? <Draft draft={m.guide} now={task} disabled={busy || keeping} onAsk={(t) => ask(t, pick)} /> : <p className={smallClass}>이전 초안</p>)}
              {m.choices && i === count - 1 && !busy && <Choices list={m.choices} disabled={keeping || chat.waiting} onPick={(c) => ask(c, pick)} />}
            </div>
          ),
        )}
        {chat.answering && (
          <div className="text-[15px]">
            <Answer text={chat.answering} />
          </div>
        )}
        {((busy && (!chat.answering || chat.doing)) || chat.waiting) && <p className="text-[15px] text-muted">{chat.doing ?? "답을 쓰는 중"}</p>}
        {chat.error && (
          <div role="alert" className="flex flex-col items-start gap-2 text-[15px] text-danger">
            <p>{chat.error}</p>
            {last?.role === "user" && !busy ? (
              <Button size="sm" onClick={() => ask(last.text, pick)}>
                <RotateCcw aria-hidden />
                다시 보내기
              </Button>
            ) : (
              !count && (
                <Button size="sm" onClick={onNew}>
                  새 대화
                </Button>
              )
            )}
          </div>
        )}
      </div>
      {draft && (
        <div className="flex flex-col gap-1 border-t border-line pt-2.5">
          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1 text-[15px] leading-snug">
              {[draft.guide && "가이드에 넣기", draft.wiki && (draft.wiki.slug ? "위키 글 고치기" : "위키에 새 글 만들기")].filter(Boolean).join(" · ")}
            </p>
            <Button variant="primary" disabled={busy || keeping || chat.waiting} onClick={() => void keep(draft)}>
              {keeping ? "넣는 중" : "확정"}
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-[15px] text-danger">
              {error}
            </p>
          )}
        </div>
      )}
      <Composer space="guide" steps="이번에 정한 것, 아는 방법을 적어 주세요" text={text} setText={setText} answering={busy} phone={phone} onAsk={ask} onStop={chat.stop} />
    </div>
  );
}

/** 초안. 가이드가 먼저, 위키도 바뀌면 그 아래. 달라지는 줄에 색을 넣는다 */
function Draft({ draft: { guide, page, wiki }, now, disabled, onAsk }: { draft: GuideDraft; now: TalkTask; disabled: boolean; onAsk: (text: string) => void }) {
  const base = useWikiPages().find((p) => p.slug === (page?.slug ?? wiki?.slug ?? now.page));
  const body = wiki && (!page || page.slug === wiki.slug) ? wiki.body : base?.body;
  const { fresh, gone } = guide && body ? changes(methodOf(body), guide) : { fresh: undefined, gone: [] };
  return (
    <div className="flex flex-col gap-2.5">
      {guide && (
        <section aria-label="가이드 초안" className="flex flex-col gap-2 rounded-2xl border border-line-strong p-4">
          <p className={smallClass}>이번 업무의 가이드{!!fresh?.size && " · 색이 있는 줄은 이번에 맞춘 곳"}</p>
          <Markdown source={guide} fresh={fresh} part />
          <Gone lines={gone} label="위키와 다르게 바꾸거나 뺀 줄" />
        </section>
      )}
      {wiki && <WikiPart wiki={wiki} open={!guide} disabled={disabled} onSplit={onAsk} />}
    </div>
  );
}
