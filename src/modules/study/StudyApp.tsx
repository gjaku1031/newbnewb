"use client";

import { ChartColumn, House, NotebookText, SquareCheckBig, Star } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { RoleContext } from "@/components/ModeToggle";
import { SideMenu, TopBar } from "@/components/shell/SideMenu";
import type { Role } from "@/lib/role";
import { api, keepExam, onConflict, openExam, reason, sendAnswers, useWaiting } from "./client";
import { MAIN_EXAM } from "./exams";
import { BookView, Books } from "./screens/Books";
import { Home } from "./screens/Home";
import { LastDayView } from "./screens/LastDay";
import { MarathonView } from "./screens/Marathon";
import { MockPeriod, MockView, MockWrong } from "./screens/Mock";
import { NoteList, NoteView } from "./screens/Notes";
import { Pick } from "./screens/Pick";
import { PlanView } from "./screens/Plan";
import { Logout } from "./Logout";
import { go, jump, kindOf, restoreScroll, unwind, useTrail, watch } from "./nav";
import { ChapterView, Progress } from "./screens/Progress";
import { Result } from "./screens/Result";
import { Saved } from "./screens/Saved";
import { Solve } from "./screens/Solve";
import { Upload } from "./screens/Upload";
import type { Chapter, Overview, Session, StartRequest } from "./types";
import { Failed, Head, Icon, secondary } from "./ui";
import "./study.css";

/**
 * 공부 모듈의 화면 전체. 화면은 주소의 # 뒤로 나눈다 (#pick, #note-6-6 …). 이동 규칙은 nav.ts.
 * 떼어낼 수 있게 newb에서 쓰는 것은 API 부르기(@/lib/api), 로그인한 사람의 권한, 옆 메뉴와 일 / 공부 전환(shell/SideMenu.tsx), 로그아웃(문제가 없을 때만), 공용 부품(ui.tsx에서 한 번 감쌈)과 색·글꼴 값뿐이다.
 */

interface Study {
  who: Role;
  /** 지금 보는 시험. 0은 사회복지사 1급 (exams.ts) */
  exam: number;
  switchExam: (no: number) => void;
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

type Tab = (typeof TABS)[number][0];

export function StudyApp() {
  const who = useContext(RoleContext);
  // 로그인을 확인한 뒤에만 그려지므로 늘 있다 (WorkspaceGate)
  return who && <InExam key={who} who={who} />;
}

/** 시험을 바꾸면 화면을 처음부터 다시 그린다. 앞 시험의 묶음이나 고른 것이 섞이지 않게 */
function InExam({ who }: { who: Role }) {
  const [exam, setExam] = useState(() => openExam(who));
  const switchExam = useCallback(
    (no: number) => {
      keepExam(who, no);
      setExam(no);
    },
    [who],
  );
  return <Screens key={exam} who={who} exam={exam} switchExam={switchExam} />;
}

/**
 * 화면의 틀. 메뉴와 일 / 공부 전환은 일 화면과 같은 부품, 같은 자리다.
 * tab: 지금 메뉴. null이면 문제를 푸는 동안처럼 메뉴가 없고, undefined면 고른 것이 없다. empty: 갈 곳이 아직 없다
 */
function Frame({ who, tab, empty, children }: { who: Role; tab: Tab | null | undefined; empty?: boolean; children: ReactNode }) {
  const places = empty ? [] : TABS.map(([to, label, icon]) => ({ href: `#${to}`, label, icon, active: to === tab }));
  return (
    <div className="study">
      {tab !== null && <SideMenu label="공부 메뉴" places={places} before={unwind} />}
      {tab !== null && who === "owner" && <TopBar home="#home" before={unwind} />}
      <div className="pane">{children}</div>
      {tab !== null && !empty && (
        <nav aria-label="공부 메뉴" className="tabs md:hidden">
          {places.map(({ href, label, icon, active }) => (
            <a key={href} href={href} aria-current={active ? "page" : undefined}>
              <Icon as={icon} size={20} />
              {label}
            </a>
          ))}
        </nav>
      )}
    </div>
  );
}

function Screens({ who, exam, switchExam }: { who: Role; exam: number; switchExam: (no: number) => void }) {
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
            // 보던 시험을 지웠으면 처음 것으로
            if (exam && !found.exams.some((e) => e.no === exam)) return switchExam(0);
            setOverview(found);
            setError(null);
          },
          (e: unknown) => setError(reason(e)),
        ),
    [who, exam, switchExam],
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

  if (!overview || !trail) {
    // 문제를 풀던 화면이면 메뉴가 잠깐 보였다 사라지지 않게
    const full = !error && (!trail || /^(solve|wrong|mock-\d|book)-/.test(hash));
    return (
      <Frame who={who} tab={full ? null : TABS.find(([to]) => to === hash)?.[0]}>
        <div className="screen">
          <main aria-busy={!error}>
            <Head title="공부" />
            {error ? <Failed message={error} onRetry={refresh} /> : <p className="tag">불러오는 중</p>}
            {error && exam > 0 && (
              <button type="button" className={secondary} onClick={() => switchExam(0)}>
                {MAIN_EXAM} 화면으로
              </button>
            )}
          </main>
        </div>
      </Frame>
    );
  }

  if (!overview.subjects.length)
    return (
      <Frame who={who} tab="home" empty>
        <div className="screen" ref={screen}>
          <main>
            <Head title="공부" />
            <p>아직 문제를 넣지 않았어요.</p>
            <Logout />
          </main>
        </div>
      </Frame>
    );

  const place = /^(note|chapter)-(\d+)-(\d+)$/.exec(hash);
  const chapter = place && overview.chapters.find((c) => c.subject === Number(place[2]) && c.no === Number(place[3]));
  const shelf = who === "owner" || overview.books > 0;
  const mock = exam === 0 && /^(mock|wrong)-([1-3])(?:-([1-3]))?$/.exec(hash);
  const bundle = /^(?:solve|result)-(.+)$/.exec(hash)?.[1];
  const opened = session?.id === bundle ? session : null;
  let tab: Tab | null;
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
  } else if (hash.startsWith("book-") && shelf) {
    tab = null;
    body = <BookView key={hash} id={hash.slice(5)} />;
  } else if (hash === "books" && shelf) {
    tab = "notes";
    body = <Books />;
  } else if (hash === "upload" && who === "owner") {
    tab = "notes";
    body = <Upload />;
  } else if (hash === "last" && !exam) {
    tab = "home";
    body = <LastDayView />;
  } else if (mock) {
    const no = Number(mock[2]);
    // 시험처럼 푸는 동안과 해설을 볼 때는 아래 메뉴가 없다
    tab = mock[3] || mock[1] === "wrong" ? null : "home";
    body = mock[1] === "wrong" ? <MockWrong no={no} /> : mock[3] ? <MockPeriod no={no} period={Number(mock[3])} /> : <MockView no={no} />;
  } else if (hash === "marathon" && !exam) {
    tab = "home";
    body = <MarathonView />;
  } else if (hash === "plan" && !exam) {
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
    <StudyContext value={{ who, exam, switchExam, overview, refresh, start, starting, trail }}>
      <Frame who={who} tab={tab}>
        <div className="screen" ref={screen} key={hash}>
          {body}
        </div>
        {(error || notice || waiting > 0) && (
          <p className={error || notice ? "status" : "status late"} role="status">
            {error ?? notice ?? `인터넷이 연결되면 답 ${waiting}개를 저장해요.`}
          </p>
        )}
      </Frame>
    </StudyContext>
  );
}

export const chapterTitle = (overview: Overview, c: Pick<Chapter, "subject"> & { chapter: number }) => ({
  subject: overview.subjects.find((s) => s.id === c.subject)?.title ?? "",
  chapter: overview.chapters.find((x) => x.subject === c.subject && x.no === c.chapter)?.title ?? "",
});
