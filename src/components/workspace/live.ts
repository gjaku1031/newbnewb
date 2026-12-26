import { PING, PONG } from "@/lib/live";
import { SCREEN } from "@/lib/api";

const BEAT_MS = 30_000;
const ANSWER_MS = 5_000;
/** 끊기면 1초, 2초, 4초 … 1분까지 늘려 가며 다시 연다. 여러 화면이 한꺼번에 몰리지 않게 조금씩 어긋낸다 */
export const retryAfter = (tries: number, random = Math.random()) => Math.min(60_000, 1_000 * 2 ** Math.min(tries, 6)) * (0.75 + random / 2);

/**
 * 다른 화면에서 바뀐 것을 듣는다. 바뀌었거나, 끊긴 사이에 바뀌었을 수 있으면 changed를 부른다. 돌려준 함수로 그만둔다.
 * 숨은 화면에서는 다시 열지 않고, 돌아왔을 때 연다 (아이패드는 화면을 끄면 알리지도 않고 연결을 끊는다).
 */
export function listen(changed: () => void): () => void {
  let socket: WebSocket | null = null;
  let tries = 0;
  let missed = false;
  let retry = 0;
  let deadline = 0;
  const visible = () => document.visibilityState === "visible";

  function open() {
    window.clearTimeout(retry);
    if (socket || !visible()) return;
    const mine = new WebSocket(`${window.location.origin.replace(/^http/, "ws")}/api/live?screen=${SCREEN}`);
    socket = mine;
    mine.onopen = () => {
      tries = 0;
      if (missed) changed();
      missed = false;
    };
    mine.onmessage = (e) => {
      window.clearTimeout(deadline);
      if (e.data !== PONG) changed();
    };
    mine.onclose = () => socket === mine && lost();
  }

  function lost() {
    window.clearTimeout(deadline);
    const old = socket;
    socket = null;
    old?.close();
    missed = true;
    retry = window.setTimeout(open, retryAfter(tries++));
  }

  /** 열려 있다고 하지만 이미 끊긴 연결을 찾아낸다 */
  function beat() {
    if (!visible() || socket?.readyState !== WebSocket.OPEN) return;
    socket.send(PING);
    window.clearTimeout(deadline);
    deadline = window.setTimeout(lost, ANSWER_MS);
  }

  function back() {
    if (!visible()) return;
    if (socket) return beat();
    tries = 0;
    open();
  }

  open();
  const timer = window.setInterval(beat, BEAT_MS);
  document.addEventListener("visibilitychange", back);
  window.addEventListener("online", back);
  return () => {
    window.clearInterval(timer);
    window.clearTimeout(retry);
    window.clearTimeout(deadline);
    document.removeEventListener("visibilitychange", back);
    window.removeEventListener("online", back);
    const old = socket;
    socket = null;
    old?.close();
  };
}
