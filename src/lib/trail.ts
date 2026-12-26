import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

/**
 * 들어온 곳 기억하기. 브라우저 방문 기록의 칸마다 표(history.state)를 붙여 둔다.
 * - trail: 앱 안에서 몇 번째 칸이고 어디서 왔는지 → '뒤로' 버튼이 들어온 곳으로, 주소로 바로 열었으면 윗단계로 간다
 * - layer: 시트·드롭다운이 떠 있는 동안의 칸 → 폰의 뒤로 가기가 화면을 떠나지 않고 시트만 닫는다
 */
interface Trail {
  /** 0이면 주소로 바로 연 화면 (앱 안에 돌아갈 곳이 없다) */
  at: number;
  /** 바로 앞 칸의 주소 (pathname + search) */
  from: string | null;
}
type Mark = { trail?: Trail; layer?: string } | null;

const START: Trail = { at: 0, from: null };
const here = () => window.location.pathname + window.location.search;
const mark = () => window.history.state as Mark;
/** Next가 적어 둔 것까지 그대로 두고 표만 바꾼다 (Next의 표가 있으면 화면을 다시 그리지 않는다) */
const stamp = (more: Mark) => window.history.replaceState({ ...window.history.state, ...more }, "", window.location.href);

/**
 * 뒤로 가기는 부른 뒤 조금 있다가 끝난다. 그사이 칸을 더하면 엉뚱한 칸이 치워지므로, 더하는 일은 끝난 다음에 한다.
 * (드롭다운을 닫자마자 옆 드롭다운을 열면 새로 연 것이 닫히던 까닭)
 */
let goingBack = false;
const afterBack: (() => void)[] = [];
export function goBack() {
  goingBack = true;
  window.history.back();
}
const whenSettled = (add: () => void) => void (goingBack ? afterBack.push(add) : add());

let trail = START;
let path: string | null = null;
let poppedTo: string | null = null;
const watchers = new Set<() => void>();

/** 주소가 바뀔 때마다 부른다 */
function arrive() {
  // 첫 주소(/)는 곧바로 업무 화면으로 바뀌므로 들어온 곳이 아니다
  if (window.location.pathname === "/") return;
  const now = here();
  const known = mark()?.trail;
  if (known) trail = known;
  else {
    if (path === null || poppedTo === now) trail = START;
    else if (path !== now) trail = { at: trail.at + 1, from: path };
    stamp({ trail });
  }
  path = now;
  poppedTo = null;
  watchers.forEach((f) => f());
}

/** 로그인한 화면 전체에 하나만. url이 바뀌면 기록한다 */
export function useRecordTrail(url: string) {
  useLayoutEffect(arrive, [url]);
}

const watch = (f: () => void) => {
  watchers.add(f);
  return () => void watchers.delete(f);
};
export const useTrail = () =>
  useSyncExternalStore(
    watch,
    () => trail,
    () => START,
  );

/** 같은 화면에서 주소의 ?…만 바꾼다. add면 방문 기록에 한 칸을 더해 뒤로 가기로 돌아올 수 있다 */
export function setSearch(params: URLSearchParams, add = false) {
  const search = params.toString();
  const url = window.location.pathname + (search && `?${search}`);
  if (add) whenSettled(() => window.history.pushState(null, "", url));
  else window.history.replaceState({ trail }, "", url);
}

/** 링크를 그냥 누른 것인지 (새 탭으로 여는 누르기가 아닌지) */
export const isPlainClick = (e: React.MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/* ───────── 시트·드롭다운 ───────── */

/** 떠 있는 것들, 아래부터 */
const layers: { id: string; close: () => void }[] = [];
/** 닫혔지만 그 위에 다른 것이 떠서 칸이 남은 것 → 그 아래에 떠 있던 수 */
const buried = new Map<string, number>();

/**
 * 떠 있는 동안 화면이 '지금 칸'에 적은 것(공부 화면이 남기는 고른 조건)은 시트의 칸에 적힌다.
 * 그 칸을 치우고 화면의 칸에 닿으면 옮겨 적는다. Next가 적은 것(__…)은 화면의 칸 것을 그대로 둔다.
 */
let carried: { href: string; state: object } | null = null;
const carry = () => {
  const state = Object.entries(window.history.state ?? {}).filter(([key]) => key !== "layer" && !key.startsWith("__"));
  carried = { href: window.location.href, state: Object.fromEntries(state) };
};

/** 이미 닫힌 시트의 칸에 내려앉았으면 한 칸 더 간다 */
const skipClosedLayer = () => {
  const id = mark()?.layer;
  if (!id || layers.some((l) => l.id === id)) return false;
  goBack();
  return true;
};

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    poppedTo = here();
    const id = mark()?.layer;
    // 지금 칸보다 위에 떠 있던 것을 닫는다
    const keep = (id === undefined ? undefined : buried.get(id)) ?? layers.findIndex((l) => l.id === id) + 1;
    for (const layer of layers.splice(keep).reverse()) layer.close();
    if (skipClosedLayer()) return;
    if (carried?.href === window.location.href) stamp(carried.state);
    carried = null;
    goingBack = false;
    for (const add of afterBack.splice(0)) add();
  });
  // 시트를 띄운 채 새로고침하면 시트는 없고 칸만 남는다
  window.setTimeout(skipClosedLayer);
}

/**
 * 떠 있는 동안 방문 기록에 한 칸을 차지한다. 뒤로 가기를 누르면 onBack, 다른 방법으로 닫히면 그 칸을 치운다.
 * 돌려주는 함수는 안에서 링크를 눌렀을 때 부른다: 곧 다른 화면으로 가므로 칸을 치우지 않는다 (남은 칸은 돌아올 때 건너뛴다).
 */
export function useBackCloses(onBack: () => void, enabled = true) {
  const latest = useRef(onBack);
  const leaving = useRef(false);
  useEffect(() => {
    latest.current = onBack;
  });
  useEffect(() => {
    if (!enabled) return;
    const id = crypto.randomUUID();
    let opened = false;
    let closed = false;
    // 한 박자 늦춘다: 개발 모드는 효과를 두 번 돌리고, 닫으면서 다른 시트를 열기도 한다
    const opening = window.setTimeout(() =>
      whenSettled(() => {
        if (closed) return;
        opened = true;
        layers.push({ id, close: () => latest.current() });
        window.history.pushState({ ...window.history.state, layer: id }, "", window.location.href);
      }),
    );
    return () => {
      closed = true;
      window.clearTimeout(opening);
      if (!opened) return;
      const i = layers.findIndex((l) => l.id === id);
      if (i < 0) return; // 뒤로 가기로 닫혔다
      layers.splice(i, 1);
      if (leaving.current) return;
      // 닫으면서 주소를 옮겼으면(새 항목 → 그 항목) 맨 위가 이 칸이 아니다
      window.setTimeout(() => {
        if (mark()?.layer !== id) return void buried.set(id, i);
        carry();
        goBack();
      });
    };
  }, [enabled]);
  return () => void (leaving.current = true);
}
