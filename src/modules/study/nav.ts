import { useState, useSyncExternalStore } from "react";

/**
 * 공부 화면의 이동. 화면은 주소의 # 뒤로 나누고(#pick, #note-6-6 …), 브라우저 기록 한 칸마다 홈에서부터의 길(trail)을 적어 둔다.
 * 화면의 X·뒤로 버튼도 기록을 한 칸 돌아가므로 폰의 밀기, Android 뒤로 버튼, 브라우저 뒤로 가기와 늘 같은 곳으로 간다.
 * 길의 길이는 기록에서 지금 자리와 같다. 규칙과 화면마다의 표는 docs/STUDY_PLAN.md '화면 이동'.
 */

export type Trail = string[];

const HOME = "home";
const TABS = [HOME, "pick", "saved", "notes", "progress"];
export const kindOf = (hash = "") => hash.split("-")[0];

/** 들어온 곳을 모르는 화면(링크로 바로 엶)의 길. 윗단계를 지나온 것으로 친다 */
export function guess(hash: string): Trail {
  if (/^note-\d+-\d+$/.test(hash)) return [HOME, "notes", hash];
  if (/^chapter-\d+-\d+$/.test(hash)) return [HOME, "progress", hash];
  if (hash === "books") return [HOME, "notes", hash];
  if (/^book-/.test(hash) || hash === "upload") return [HOME, "notes", "books", hash];
  if (/^(solve|result)-/.test(hash) || /^mock-[1-3](-[1-3])?$/.test(hash)) return [HOME, hash];
  if (/^wrong-[1-3]$/.test(hash)) return [HOME, hash.replace("wrong", "mock"), hash];
  return (TABS.includes(hash) || ["last", "plan", "marathon"].includes(hash)) && hash !== HOME ? [HOME, hash] : [HOME];
}

/** 지금 길에서 to로 갈 때의 새 길 */
export function next(trail: Trail, to: string): Trail {
  const at = trail.indexOf(to);
  if (at >= 0) return trail.slice(0, at + 1);
  // 아래 메뉴끼리는 쌓지 않는다. 어느 메뉴에서든 뒤로 한 번이면 홈이다
  if (TABS.includes(to)) return [HOME, to];
  // 다른 노트로 옮기기, 다 풀고 결과 보기, 다시 풀기는 지금 자리를 바꾼다. 들어온 곳은 그대로다
  const from = kindOf(trail.at(-1));
  const same = from === kindOf(to) || (from === "solve" && kindOf(to) === "result") || (from === "result" && kindOf(to) === "solve");
  return [...(same ? trail.slice(0, -1) : trail), to];
}

/* ───────── 브라우저 기록 ───────── */

/** 기록 한 칸에 적어 두는 것 */
interface Entry {
  trail: Trail;
  /** 들어온 곳을 몰라 짐작한 길 */
  guessed?: boolean;
  /** 돌아왔을 때 되살릴 것: 보던 탭 같은 값과 스크롤 위치 */
  kept?: Record<string, unknown>;
  scroll?: number[];
}

let trail: Trail | null = null;
/** 기록을 여러 칸 돌아가는 중이면 도착해서 할 일 */
let landing: (() => void) | null = null;
const listeners = new Set<() => void>();

const read = () => (window.history.state as { study?: Entry } | null)?.study;
/** 지금 칸에 덧붙여 적는다 */
const note = (change: Partial<Entry>) => {
  const entry = read();
  if (entry) window.history.replaceState({ ...window.history.state, study: { ...entry, ...change } }, "");
};
/** 홈은 # 없이 (/study) */
const url = (path: Trail) => (path.length > 1 ? `#${path.at(-1)}` : window.location.pathname + window.location.search);
const show = (path: Trail | null) => {
  trail = path;
  listeners.forEach((l) => l());
};

/** 지금 칸을 path의 from번째로 바꾸고 나머지를 위에 쌓는다 */
function lay(path: Trail, from: number, guessed?: boolean) {
  for (let i = from; i < path.length; i++) {
    const part = path.slice(0, i + 1);
    window.history[i === from ? "replaceState" : "pushState"]({ study: { trail: part, guessed } satisfies Entry }, "", url(part));
  }
}

const scrollers = () => [...document.querySelectorAll(".study .screen :is(main, aside)")];
const keepScroll = () => note({ scroll: scrollers().map((e) => e.scrollTop) });

/** 기록을 n칸 돌아간 다음 run. 도착하기 전에 또 누른 것은 무시한다 */
function back(n: number, run: () => void) {
  landing = run;
  window.history.go(-n);
  // 브라우저가 돌아가지 않았을 때 버튼이 먹통이 되지 않게
  setTimeout(() => landing === run && (landing = null), 1000);
}

function move(to: Trail) {
  if (!trail || landing) return;
  const now = trail;
  let shared = 0;
  while (shared < to.length && to[shared] === now[shared]) shared++;
  if (shared === now.length && shared === to.length) return;
  keepScroll();
  if (shared === now.length) {
    const path = { study: { trail: to } satisfies Entry };
    window.history.pushState(path, "", url(to));
    return show(to);
  }
  const arrive = () => {
    // 앞으로 가기로 온 칸은 아래 칸이 그 사이 바뀌었을 수 있어, 다르면 맞춘다
    if (read()?.trail.join() !== to.join()) lay(to, to.length - 1);
    show(to);
  };
  const steps = now.length - to.length;
  if (steps) back(steps, arrive);
  else arrive();
}

export const go = (hash: string) => trail && move(next(trail, hash));
/** 어디서든 홈 바로 위에 연다. 계획의 걸음을 잇달아 해도 X와 뒤로는 홈이다 */
export const jump = (hash: string) => trail && move([HOME, hash]);
/** 들어온 곳으로 */
export const leave = () => trail && trail.length > 1 && move(trail.slice(0, -1));

/** 들어온 곳을 모르고 연 화면의 윗단계를 나중에 알았을 때 끼워 넣는다 */
export function under(parents: Trail) {
  const entry = read();
  // 뒤로 간 직후에는 기록이 먼저 바뀌고 화면은 아직 그 전 것일 수 있다. 그때 적으면 떠난 화면이 되살아난다
  if (!trail || landing || !entry?.guessed || entry.trail.join() !== trail.join()) return;
  const path = [HOME, ...parents, trail.at(-1)!];
  lay(path, 1);
  show(path);
}

/** 공부 화면을 떠나기 전에(일 / 공부 전환) 쌓인 칸을 걷어, 갔다 와도 같은 화면이 되풀이되지 않게 한다 */
export const unwind = () =>
  new Promise<void>((done) => {
    if (!trail || trail.length === 1 || landing) return done();
    back(trail.length - 1, done);
  });

/** 공부 화면을 열 때 시작하고, 돌려준 것을 부르면 끝난다 */
export function watch() {
  const page = window.location.pathname;
  const open = () => {
    const known = read()?.trail;
    const path = known ?? guess(window.location.hash.slice(1));
    if (!known) lay(path, 0, true);
    show(path);
  };
  const popped = () => {
    if (window.location.pathname !== page) return;
    const arrive = landing;
    landing = null;
    if (arrive) return arrive();
    const known = read()?.trail;
    if (known) return show(known);
    // 주소창에서 #을 직접 바꾼 것. 기록은 이미 한 칸 늘었다
    const path = [...(trail ?? [HOME]), window.location.hash.slice(1) || HOME];
    lay(path, path.length - 1);
    show(path);
  };
  const clicked = (e: MouseEvent) => {
    const link = (e.target as Element).closest?.('.study a[href^="#"]');
    if (!link || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(link.getAttribute("href")!.slice(1));
  };
  open();
  window.addEventListener("popstate", popped);
  window.addEventListener("pagehide", keepScroll);
  document.addEventListener("click", clicked);
  return () => {
    window.removeEventListener("popstate", popped);
    window.removeEventListener("pagehide", keepScroll);
    document.removeEventListener("click", clicked);
    trail = landing = null;
  };
}

const subscribe = (changed: () => void) => {
  listeners.add(changed);
  return () => void listeners.delete(changed);
};
export const useTrail = () => useSyncExternalStore(subscribe, () => trail, () => null);

/** useState와 같지만, 다른 화면에 갔다가 돌아오거나 새로고침해도 남는다 */
export function useKept<T>(name: string, first: T) {
  const [value, setValue] = useState<T>(() => (read()?.kept?.[name] as T | undefined) ?? first);
  const set = (now: T) => {
    setValue(now);
    note({ kept: { ...read()?.kept, [name]: now } });
  };
  return [value, set] as const;
}

/** 떠날 때의 스크롤 위치로. 글을 받아 온 뒤에야 길어지는 화면이 있어, 손을 대기 전까지 기다렸다 맞춘다 */
export function restoreScroll(screen: HTMLElement) {
  const wanted = read()?.scroll;
  if (!wanted?.some(Boolean)) return;
  const stop = () => {
    watcher.disconnect();
    clearTimeout(timer);
    for (const kind of ["pointerdown", "wheel", "keydown"]) window.removeEventListener(kind, stop);
  };
  const apply = () => {
    const boxes = scrollers();
    wanted.forEach((top, i) => boxes[i] && (boxes[i].scrollTop = top));
    if (wanted.every((top, i) => boxes[i] && Math.abs(boxes[i].scrollTop - top) < 2)) stop();
  };
  const watcher = new MutationObserver(apply);
  watcher.observe(screen, { childList: true, subtree: true });
  const timer = setTimeout(stop, 8000);
  for (const kind of ["pointerdown", "wheel", "keydown"]) window.addEventListener(kind, stop);
  apply();
  return stop;
}
