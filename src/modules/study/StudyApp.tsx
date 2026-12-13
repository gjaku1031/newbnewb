"use client";

import { ChartColumn, House, NotebookText, SquareCheckBig, Star } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { RoleContext } from "@/components/ModeToggle";
import type { Role } from "@/lib/role";
import { api, onConflict, reason, sendAnswers, useWaiting } from "./client";
import { Home } from "./screens/Home";
import { LastDayView } from "./screens/LastDay";
import { MarathonView } from "./screens/Marathon";
import { MockPeriod, MockView, MockWrong } from "./screens/Mock";
import { NoteList, NoteView } from "./screens/Notes";
import { Pick } from "./screens/Pick";
import { PlanView } from "./screens/Plan";
import { Logout } from "./Logout";
import { go, jump, kindOf, restoreScroll, useTrail, watch } from "./nav";
import { ChapterView, Progress } from "./screens/Progress";
import { Result } from "./screens/Result";
import { Saved } from "./screens/Saved";
import { Solve } from "./screens/Solve";
import type { Chapter, Overview, Session, StartRequest } from "./types";
import { Corner, Failed, Head, Icon } from "./ui";
import "./study.css";

/**
 * 공부 모듈의 화면 전체. 화면은 주소의 # 뒤로 나눈다 (#pick, #note-6-6 …). 이동 규칙은 nav.ts.
 * 떼어낼 수 있게 newb에서 쓰는 것은 API 부르기(@/lib/api), 로그인한 사람의 권한, 일 / 공부 전환, 로그아웃(문제가 없을 때만), 공용 부품(ui.tsx에서 한 번 감쌈)과 색·글꼴 값뿐이다.
 */

interface Study {
  who: Role;
  overview: Overview;
  /** 한눈에 보기를 다시 받는다 (남은 답을 먼저 보내고) */
  refresh: () => Promise<void>;
  start: (request: StartRequest) => void;
  starting: boolean;
  /** 홈에서 이 화면까지의 길 */
  trail: string[];
}
const StudyContext = createContext<Study | null>(null);
export const useStudy = () => useContext(StudyContext)!;

const TABS = [
  ["home", "홈", House],
  ["pick", "풀기", SquareCheckBig],
  ["saved", "즐겨찾기", Star],
  ["notes", "노트", NotebookText],
  ["progress", "성취도", ChartColumn],
] as const;

/** corner: 오른쪽 위에 둘 것 (일 / 공부 전환). 문제를 푸는 동안에는 나오지 않는다 */
export function StudyApp({ corner }: { corner: ReactNode }) {
  const who = useContext(RoleContext);
  // 로그인을 확인한 뒤에만 그려지므로 늘 있다 (WorkspaceGate)
  if (!who) return null;
  return (
    <Corner value={corner}>
      <Screens key={who} who={who} />
    </Corner>
  );
}

function Screens({ who }: { who: Role }) {
  const trail = useTrail();
  const hash = trail?.at(-1) ?? "home";
  const [overview, setOverview] = useState<Overview | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const waiting = useWaiting(who);
  const screen = useRef<HTMLDivElement>(null);

  const refresh = useCallback(
    () =>
      sendAnswers(who)
        .then(api.overview)
        .then(
          (found) => {
            setOverview(found);
            setError(null);
          },
          (e: unknown) => setError(reason(e)),
        ),
    [who],
  );

  useEffect(watch, []);

  const ready = overview !== null && trail !== null;
  const solving = kindOf(hash) === "solve";
  useEffect(() => {
    if (!solving || !ready) void refresh();
  }, [solving, ready, refresh]);

  // 못 보낸 답은 인터넷이 돌아오거나 화면을 다시 열 때 보낸다
  useEffect(() => {
    const send = () => void sendAnswers(who);
    // 켜 둔 채 날이 바뀌거나 다른 기기에서 푼 것을 따라잡는다
    const shown = () => void (document.visibilityState === "visible" && kindOf(window.location.hash.slice(1)) !== "solve" ? refresh() : sendAnswers(who));
    onConflict(() => {
      setSession(null);
      setNotice("다른 기기에서 이어서 푼 문제예요. 거기까지 푼 것으로 이어 가요.");
      setTimeout(setNotice, 8000, null);
    });
    const timer = setInterval(send, 20_000);
    window.addEventListener("online", send);
    document.addEventListener("visibilitychange", shown);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", send);
      document.removeEventListener("visibilitychange", shown);
    };
  }, [who, refresh]);

  useLayoutEffect(() => (ready && screen.current ? restoreScroll(screen.current) : undefined), [hash, ready]);

  // 화면이 바뀌면 제목으로 초점을 옮긴다 (화면 읽기 프로그램과 키보드)
  useEffect(() => {
    if (ready) screen.current?.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
  }, [hash, ready]);

  const start = async (request: StartRequest) => {
    setStarting(true);
    setError(null);
    setNotice(null);
    try {
      await sendAnswers(who);
      const made = await api.start(request);
      setSession(made);
      (request.from === "plan" ? jump : go)(`solve-${made.id}`);
    } catch (e) {
      setError(reason(e));
    } finally {
      setStarting(false);
    }
  };

  if (!overview || !trail)
    return (
      <div className="study">
        <div className="screen">
          <main aria-busy={!error}>
            <Head title="공부" />
            {error ? <Failed message={error} onRetry={refresh} /> : <p className="tag">불러오는 중</p>}
          </main>
        </div>
      </div>
    );

  if (!overview.subjects.length)
    return (
      <div className="study">
        <div className="screen" ref={screen}>
          <main>
            <Head title="공부" />
            <p>아직 문제를 넣지 않았어요.</p>
            <Logout />
          </main>
        </div>
      </div>
    );

  const place = /^(note|chapter)-(\d)-(\d+)$/.exec(hash);
  const chapter = place && overview.chapters.find((c) => c.subject === Number(place[2]) && c.no === Number(place[3]));
  const mock = /^(mock|wrong)-([1-3])(?:-([1-3]))?$/.exec(hash);
  const bundle = /^(?:solve|result)-(.+)$/.exec(hash)?.[1];
  const opened = session?.id === bundle ? session : null;
  let tab: (typeof TABS)[number][0] | null;
  let body: ReactNode;
  if (opened && opened.results.length >= opened.ids.length) {
    tab = "pick";
    body = <Result session={opened} />;
  } else if (bundle) {
    tab = null;
    body = <Solve key={bundle} session={opened} sessionId={bundle} onChange={setSession} />;
  } else if (chapter && place[1] === "chapter") {
    tab = "progress";
    body = <ChapterView chapter={chapter} />;
  } else if (hash === "notes" || (chapter?.hasNote && place?.[1] === "note")) {
    tab = "notes";
    body = chapter ? <NoteView key={hash} chapter={chapter} /> : <NoteList />;
  } else if (hash === "last") {
    tab = "home";
    body = <LastDayView />;
  } else if (mock) {
    const no = Number(mock[2]);
    // 시험처럼 푸는 동안과 해설을 볼 때는 아래 메뉴가 없다
    tab = mock[3] || mock[1] === "wrong" ? null : "home";
    body = mock[1] === "wrong" ? <MockWrong no={no} /> : mock[3] ? <MockPeriod no={no} period={Number(mock[3])} /> : <MockView no={no} />;
  } else if (hash === "marathon") {
    tab = "home";
    body = <MarathonView />;
  } else if (hash === "plan") {
    tab = "home";
    body = <PlanView />;
  } else if (hash === "pick") {
    tab = "pick";
    body = <Pick />;
  } else if (hash === "saved") {
    tab = "saved";
    body = <Saved />;
  } else if (hash === "progress") {
    tab = "progress";
    body = <Progress />;
  } else {
    tab = "home";
    body = <Home />;
  }

  return (
    <StudyContext value={{ who, overview, refresh, start, starting, trail }}>
      <div className="study">
        <div className="screen" ref={screen} key={hash}>
          {body}
        </div>
        {(error || notice || waiting > 0) && (
          <p className={error || notice ? "status" : "status late"} role="status">
            {error ?? notice ?? `인터넷이 연결되면 답 ${waiting}개를 저장해요.`}
          </p>
        )}
        {tab && (
          <nav aria-label="공부 메뉴">
            {TABS.map(([to, text, icon]) => (
              <a key={to} href={`#${to}`} aria-current={to === tab ? "page" : undefined}>
                <Icon as={icon} />
                {text}
              </a>
            ))}
          </nav>
        )}
      </div>
    </StudyContext>
  );
}

export const chapterTitle = (overview: Overview, c: Pick<Chapter, "subject"> & { chapter: number }) => ({
  subject: overview.subjects.find((s) => s.id === c.subject)?.title ?? "",
  chapter: overview.chapters.find((x) => x.subject === c.subject && x.no === c.chapter)?.title ?? "",
});
