import { loginEndsSoon, type RunnerView } from "./jobs";

/**
 * 실행기 상태 → 화면에 보일 안내. 설명은 docs/JOBS.md
 *
 * 어떤 상태여도 메모를 맡길 수 있다: 저장되고, 실행기가 돌아오면 저절로 정리된다. 그래서 버튼은 막지 않고 까닭만 알린다.
 */
export interface RunnerNotice {
  /** 안내 한두 문장. null이면 알릴 것이 없다 */
  text: string | null;
  /** 지금 맡기면 바로 처리되는지. false면 '정리 중' 대신 '나중에 정리됨'으로 보인다 */
  working: boolean;
  /** 메모를 맡길 수 있는지 (지금은 늘 true) */
  canSubmit: boolean;
}

const LATER = "메모는 저장되고, 다시 이어지면 저절로 정리돼요.";
const WAITING: Record<Exclude<RunnerView["state"], "ok">, string> = {
  off: `Claude를 돌리는 서버와 연결이 끊겼어요. ${LATER}`,
  login: `서버의 Claude 로그인이 풀렸어요. 다시 로그인해야 해요. ${LATER}`,
  limit: `Claude 사용 한도를 다 썼어요. 한도가 풀리면 이어서 해요. ${LATER}`,
};

const day = (iso: string) => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" }).format(new Date(iso));

export function runnerNotice(runner: RunnerView, now = Date.now()): RunnerNotice {
  if (runner.state !== "ok") return { text: WAITING[runner.state], working: false, canSubmit: true };
  if (!loginEndsSoon(runner, now)) return { text: null, working: true, canSubmit: true };
  return { text: `서버의 Claude 로그인이 ${day(runner.loginExpiresAt!)}에 끝나요. 그 전에 다시 로그인해 주세요.`, working: true, canSubmit: true };
}
