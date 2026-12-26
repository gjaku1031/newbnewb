"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, get, post, remove } from "@/lib/api";
import { markOf, type ChatSeen } from "@/lib/chat";
import type { TalkTask } from "@/lib/wikiDraft";
import type { Space, WorkEvent, WorkMessage, WorkOptions, WorkSession, WorkTalk } from "@/lib/workChat";

/** 이 서버의 Claude Code 세션과 나누는 대화. 대화는 서버의 세션에 남고, 창을 닫아도 답은 끝까지 한다 */

const reason = (e: unknown) => (e instanceof ApiError ? e.message : "인터넷에 연결되지 않았어요. 잠시 뒤 다시 해 주세요.");

export function useSessions(space: Space) {
  const [list, setList] = useState<WorkSession[]>();
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    () =>
      get<WorkSession[]>(`claude/${space}/sessions`).then(
        (l) => {
          setList(l);
          setError(null);
        },
        (e: unknown) => setError(reason(e)),
      ),
    [space],
  );
  useEffect(() => void load(), [load]);
  const del = async (id: string) => {
    try {
      await remove(`claude/${space}/sessions/${id}`);
      setList((l) => l?.filter((s) => s.id !== id));
      setError(null);
    } catch (e) {
      setError(reason(e));
    }
  };
  return { list, error, load, del };
}

/* ───────── 모델과 effort, 명령 ───────── */

export interface Pick {
  model?: string;
  effort?: string;
}
const pickKey = (space: Space) => `newb.chat.pick.${space}`;
export function savedPick(space: Space): Pick {
  try {
    return JSON.parse(localStorage.getItem(pickKey(space)) ?? "{}") as Pick;
  } catch {
    return {};
  }
}

const optionsKey = (space: Space) => `newb.chat.options.${space}`;
/** 지난번에 받은 모델 목록. 새로 받는 동안 이것을 먼저 보인다 (명령은 받은 뒤에) */
function knownOptions(space: Space): WorkOptions | undefined {
  try {
    const known = JSON.parse(localStorage.getItem(optionsKey(space)) ?? "null") as Omit<WorkOptions, "commands"> | null;
    return known ? { ...known, commands: [] } : undefined;
  } catch {
    return undefined;
  }
}
const loading: Partial<Record<Space, Promise<WorkOptions>>> = {};
/** 목록을 받아 기억해 둔다. 받는 중이면 같이 기다린다 */
const loadOptions = (space: Space) =>
  (loading[space] ??= get<WorkOptions>(`claude/${space}/options`)
    .then((found) => {
      try {
        localStorage.setItem(optionsKey(space), JSON.stringify({ models: found.models, model: found.model, effort: found.effort }));
      } catch {
        /* 저장이 막혀 있으면 매번 받는다 */
      }
      return found;
    })
    .finally(() => delete loading[space]));

/** 쓸 수 있는 것은 Claude Code에 물어본다. 고른 것은 이 기기에 남고, 목록에서 사라졌으면 기본으로 돌아간다 */
export function useOptions(space: Space) {
  const [options, setOptions] = useState(() => knownOptions(space));
  const [saved, setSaved] = useState(() => savedPick(space));
  useEffect(() => {
    loadOptions(space).then(setOptions, () => {});
  }, [space]);
  const chosen = options?.models.find((m) => m.value === saved.model);
  const model = chosen ?? options?.models.find((m) => m.value === options.model);
  const effort = [saved.effort, options?.effort].find((e) => e && model?.efforts.includes(e));
  const choose = (next: Pick) => {
    const now = { model: model?.value, effort, ...next };
    setSaved(now);
    try {
      localStorage.setItem(pickKey(space), JSON.stringify(now));
    } catch {
      /* 저장이 막혀 있으면 이번 화면에서만 */
    }
  };
  return { options, model, effort, choose };
}

/* ───────── 대화 하나 ───────── */

/** 화면에 보이는 말. at: 이 창에서 물었을 때 보던 것 */
export type Shown = WorkMessage & { at?: ChatSeen };

const LOOKING: Record<string, string> = {
  Read: "파일을 읽는 중",
  Grep: "글을 찾는 중",
  Glob: "파일을 찾는 중",
  mcp__newb__find_in_books: "책을 찾아보는 중",
  mcp__newb__read_book_pages: "책을 읽는 중",
  mcp__newb__preview_addition: "넣을 글을 다듬는 중",
  mcp__newb__show_draft: "가이드를 쓰는 중",
  mcp__newb__read_wiki: "위키를 읽는 중",
  mcp__newb__show_wiki: "위키 초안을 쓰는 중",
  mcp__newb__offer_choices: "고를 답을 정리하는 중",
};
/** 물을 때 함께 보내는 것. page: 업무 화면에서 보고 있는 위키 글 */
interface With {
  seen?: ChatSeen | null;
  task?: TalkTask;
  page?: string;
}
const LOST = "답을 받다가 연결이 끊겼어요. 대화를 다시 열면 답이 이어져 있어요.";

/** id가 없으면 새 대화. onId: 새 대화나 사본의 번호가 정해졌을 때 */
export function useTalk(space: Space, id: string | null, onId: (id: string) => void) {
  const [talk, setTalk] = useState<WorkTalk>();
  /** 이 창에서 묻고 받은 것 (서버에서 다시 받으면 비운다) */
  const [added, setAdded] = useState<Shown[]>([]);
  const [tokens, setTokens] = useState<number>();
  const [answering, setAnswering] = useState<string | null>(null);
  const [doing, setDoing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const live = useRef<{ stopped: boolean; id: string | null } | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  // 연 대화를 받아 온다. 다른 창에서 물은 것에 답하는 중이면 끝날 때까지 다시 본다
  useEffect(() => {
    if (!id || live.current) return;
    let on = true;
    let timer: number | undefined;
    const load = () =>
      get<WorkTalk>(`claude/${space}/sessions/${id}`).then(
        (t) => {
          if (!on || live.current) return;
          setTalk(t);
          setTokens(t.tokens);
          setAdded([]);
          setError(null);
          if (t.state === "answering") timer = window.setTimeout(load, 2_500);
        },
        (e: unknown) => on && setError(reason(e)),
      );
    void load();
    return () => {
      on = false;
      window.clearTimeout(timer);
    };
  }, [space, id]);

  const ask = async (text: string, pick: Pick, { seen, task, page }: With) => {
    const me = { stopped: false, id };
    live.current = me;
    const fork = talk?.state === "open";
    setAdded((a) => [...a, { role: "user", text, ...(seen && { seen: markOf(seen), at: seen }) }]);
    setAnswering("");
    setDoing(null);
    setError(null);
    let got = "";
    let draft: WorkMessage["draft"];
    let guide: WorkMessage["guide"];
    let choices: WorkMessage["choices"];
    let failed: string | null = null;
    let ended = false;
    try {
      const body = { text, ...pick, ...(id && { id, fork }), problem: seen?.problem, note: seen?.note, task, page };
      const res = await fetch(`/api/claude/${space}/ask`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok || !res.body) throw new ApiError(res.status, ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "답을 받지 못했어요.");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const lines = (rest + value).split("\n");
        rest = lines.pop()!;
        for (const line of lines.filter(Boolean)) {
          const e = JSON.parse(line) as WorkEvent;
          if ("id" in e) {
            me.id = e.id;
            if (e.id !== id && alive.current) {
              onId(e.id);
              setTalk((t) => (t ? { ...t, id: e.id, state: undefined } : t));
            }
          } else if ("text" in e) {
            got += e.text;
            setAnswering(got);
            setDoing(null);
          } else if ("tool" in e) setDoing(LOOKING[e.tool] ?? "살펴보는 중");
          else if ("draft" in e) draft = e.draft;
          else if ("guide" in e) guide = e.guide;
          else if ("choices" in e) choices = e.choices;
          else if ("tokens" in e) setTokens(e.tokens);
          else {
            ended = true;
            if ("error" in e) failed = e.error;
          }
        }
      }
      if (!ended) failed = LOST;
    } catch (e) {
      failed = e instanceof ApiError ? e.message : LOST;
    }
    live.current = null;
    if (!alive.current) return;
    if (got.trim() || draft || guide || choices) setAdded((a) => [...a, { role: "assistant", text: got, draft, guide, choices }]);
    setAnswering(null);
    setDoing(null);
    setError(me.stopped ? "여기서 멈췄어요." : failed);
  };

  const stop = () => {
    const now = live.current;
    if (now?.id) {
      now.stopped = true;
      void post(`claude/${space}/sessions/${now.id}/stop`).catch((e: unknown) => setError(reason(e)));
    }
  };

  const messages: Shown[] = [...(talk?.messages ?? []), ...added];
  return { talk, messages, tokens, loading: !!id && !talk && !added.length && !error, waiting: talk?.state === "answering" && answering === null, answering, doing, error, ask: (text: string, pick: Pick, more: With) => void ask(text, pick, more), stop };
}
