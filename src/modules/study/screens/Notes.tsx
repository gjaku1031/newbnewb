import clsx from "clsx";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChatButton, useSeen } from "@/components/chat/Chat";
import { buttonClass } from "@/components/ui";
import { Added } from "../Added";
import { api, reason, watchAdds } from "../client";
import { placeAdds, roundOf, subjectIn } from "../logic";
import { leave, useKept } from "../nav";
import { chapterTitle, useStudy } from "../StudyApp";
import { usePlan } from "./Plan";
import type { Addition, Chapter, NotePage, NoteQuiz } from "../types";
import { CiteList, citesIn, Dropdown, Failed, FigureView, Head, Icon, Quote, Rich, Seg, source, Warn, WithCites, primary, secondary } from "../ui";

let last = 0;
/** 받아 둔 노트. 문제를 풀고 돌아오면 기다리지 않고 보던 자리를 바로 보여 준다 */
const pages = new Map<string, NotePage>();

/** 과목을 고르면 나오는 단원 목록. 노트가 있는 단원만 열린다 */
function Chapters({ current }: { current?: Chapter }) {
  const { overview } = useStudy();
  const [subject, setSubject] = useState(() => (last = current?.subject ?? subjectIn(overview, last || overview.chapters.find((c) => c.hasNote)?.subject)));
  return (
    <>
      <Dropdown label="과목" options={overview.subjects.map((s) => [s.id, s.title])} value={subject} onChange={(id) => setSubject((last = id))} />
      <ul className="list">
        {overview.chapters
          .filter((c) => c.subject === subject)
          .map((c) => (
            <li key={c.no}>
              {c.hasNote ? (
                <a href={`#note-${c.subject}-${c.no}`} aria-current={c.no === current?.no && c.subject === current.subject ? "page" : undefined}>
                  <span className="g">
                    {c.no}. {c.title}
                  </span>
                  <Icon as={ChevronRight} size={20} />
                </a>
              ) : (
                <div className="it off">
                  <span className="g">
                    {c.no}. {c.title}
                  </span>
                  <small>준비 중</small>
                </div>
              )}
            </li>
          ))}
      </ul>
    </>
  );
}

export function NoteList() {
  const { overview, who } = useStudy();
  return (
    <main>
      <Head title="정리 노트" />
      <div className="fit grp">
        {/* 아래 메뉴는 일 화면과 칸이 같아야 해서 책은 여기로 들어간다 */}
        {(overview.books > 0 || who === "owner") && (
          <ul className="list">
            <li>
              <a href="#books">
                <span className="g">책</span>
                <small>{overview.books ? `${overview.books}권` : "아직 없어요"}</small>
                <Icon as={ChevronRight} size={20} />
              </a>
            </li>
          </ul>
        )}
        <Chapters />
      </div>
    </main>
  );
}

export function NoteView({ chapter }: { chapter: Chapter }) {
  const { who, start, starting, trail, overview, refresh } = useStudy();
  const { run } = usePlan();
  const { subject, no } = chapter;
  const name = `${who}-${subject}-${no}`;
  const [page, show] = useState<NotePage | null>(pages.get(name) ?? null);
  const setPage = useCallback(
    (now: NotePage) => {
      pages.set(name, now);
      show(now);
    },
    [name],
  );
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** 회독 계획의 1회독에서 아직 문제가 남은 단원. 노트 → OX 퀴즈 → 문제로 이어 준다 */
  const inPlan = overview.plan?.round === 1 && chapter.left > 0;
  const [tab, setTab] = useKept<"note" | "summary" | "quiz">("tab", inPlan && chapter.noteDone && !chapter.quizDone ? "quiz" : "note");
  const finish = (kind: "note" | "quiz") =>
    api.finishStep({ subject, chapter: no, kind }).then(
      () => (setError(null), void refresh()),
      (e: unknown) => setError(reason(e)),
    );
  const solvePlan = () => run({ kind: "chapter", subject, chapter: no });
  /** 주석을 달고 있는 줄 */
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    let stale = false;
    api.note(subject, no).then(
      (found) => !stale && (setPage(found), setError(null)),
      (e: unknown) => !stale && setError(reason(e)),
    );
    return () => void (stale = true);
  }, [subject, no, attempt, setPage]);
  useEffect(
    () =>
      watchAdds((to, change) => {
        const now = pages.get(name);
        if (now && "subject" in to && to.subject === subject && to.chapter === no) setPage({ ...now, adds: change(now.adds) });
      }),
    [name, subject, no, setPage],
  );

  const save = async (text: string) => {
    const memo = { subject, chapter: no, line: line!, text: text.trim() };
    const failed = await api.memo(memo).then(() => null, reason);
    if (failed) return failed;
    const memos = { ...page!.memos, [memo.line]: memo.text };
    if (!memo.text) delete memos[memo.line];
    setPage({ ...page!, memos });
    setLine(null);
    return null;
  };
  const solveOne = (id: string) => start({ from: "ids", ids: [id] });
  const related = (ids?: string[]) =>
    ids && (
      <span className="qs">
        {ids.map((id) => (
          <button key={id} type="button" className="qb" disabled={starting} onClick={() => solveOne(id)}>
            {roundOf(id)}
          </button>
        ))}
      </span>
    );

  const note = page?.note;
  const lines = useMemo(() => note?.lines.filter((l) => l.kind === "text").map(({ id, text }) => ({ id, text })) ?? [], [note]);
  const bookName = `${chapterTitle(overview, { subject, chapter: no }).subject} ${no}장 노트`;
  useSeen(useMemo(() => (lines.length ? { name: bookName, lines, note: { subject, chapter: no, line } } : null), [bookName, lines, subject, no, line]));
  const added = placeAdds(page?.adds ?? [], lines);
  const to = { subject, chapter: no };
  const noted = note ? citesIn(note.lines.map((l) => ("text" in l ? l.text : ""))) : [];
  return (
    <div className="split">
      <aside className="wide">
        <Chapters current={chapter} />
      </aside>
      <div className="note">
        <main>
          <Head
            back={
              // 넓은 화면에서는 목록이 옆에 있어, 다른 곳에서 들어왔을 때만 나온다
              <button type="button" className={clsx("ic back", trail.at(-2) === "notes" && "narrow")} aria-label="뒤로" onClick={leave}>
                <Icon as={ChevronLeft} />
              </button>
            }
            title={chapter.title}
          />
          {error && !page && <Failed message={error} onRetry={() => setAttempt(attempt + 1)} />}
          {note && (
            <>
              <Seg
                label="보기"
                options={[
                  ["note", "노트"],
                  ["summary", "요약"],
                  ["quiz", "퀴즈"],
                ]}
                value={tab}
                onChange={(t) => {
                  setTab(t);
                  setLine(null);
                }}
              />
              {tab === "note" && (
                <WithCites cites={note.cites} order={noted}>
                  <div className="nt">
                    {note.lines.map((l, i) => {
                      if (l.kind === "title") return <h2 key={i}>{l.text}</h2>;
                      if (l.kind === "figure") return <FigureView key={i} figure={l.figure} />;
                      if (l.kind === "cite")
                        return (
                          <figure key={i}>
                            <Quote cite={note.cites[l.cite]} />
                            <figcaption>
                              <small>{source(note.cites[l.cite])}</small>
                            </figcaption>
                          </figure>
                        );
                      if (l.kind === "error")
                        return (
                          <Warn key={i} title="책 오류 주의">
                            <p>
                              <Rich text={l.text} />
                            </p>
                            {related(l.questions)}
                          </Warn>
                        );
                      return <Line key={i} text={l.text} memo={page.memos[l.id]} open={line === l.id} onOpen={() => setLine(line === l.id ? null : l.id)} related={related(l.questions)} adds={added.at[l.id]} to={to} />;
                    })}
                    {added.rest.length > 0 && <h2>내가 더한 설명</h2>}
                    <Added list={added.rest} to={to} lost />
                  </div>
                  <CiteList cites={note.cites} order={noted} />
                </WithCites>
              )}
              {tab === "summary" && (
                <ul className="list">
                  {note.summary.map((s) => (
                    <li key={s}>
                      <div className="it">{s}</div>
                    </li>
                  ))}
                </ul>
              )}
              {tab === "quiz" && <Quiz quiz={note.quiz} onSolve={solveOne} onEnd={inPlan ? () => void finish("quiz").then(solvePlan) : undefined} endText={`문제 ${chapter.left}개 풀기`} />}
              {error && <p role="alert">{error}</p>}
              {!line && inPlan && (
                <div className="grp">
                  {tab !== "quiz" && note.quiz.length > 0 && (
                    <button
                      type="button"
                      className={primary}
                      onClick={(e) => {
                        void finish("note");
                        setTab("quiz");
                        e.currentTarget.closest("main")?.scrollTo(0, 0);
                      }}
                    >
                      다 읽었어요. OX 퀴즈로
                    </button>
                  )}
                  <button type="button" className={secondary} disabled={starting} onClick={solvePlan}>
                    건너뛰고 문제 {chapter.left}개 풀기
                  </button>
                </div>
              )}
              {!line && !inPlan && chapter.total[0] > 0 && (
                <button type="button" className={secondary} disabled={starting} onClick={() => start({ from: "pick", scope: { kind: "chapter", subject, chapter: no }, freq: 0, first: "new", count: 10 })}>
                  이 단원 문제 풀기
                </button>
              )}
            </>
          )}
        </main>
        {line && <MemoForm key={line} before={page!.memos[line] ?? ""} onSave={save} onClose={() => setLine(null)} />}
      </div>
    </div>
  );
}

/** 줄 글을 누르면 주석을 단다. 각주와 관련 기출은 따로 눌린다 */
function Line({ text, memo, open, onOpen, related, adds, to }: { text: string; memo?: string; open: boolean; onOpen: () => void; related: React.ReactNode; adds?: Addition[]; to: { subject: number; chapter: number } }) {
  const body = text.replace(/\[\[\w+\]\]/g, "");
  return (
    <div className="ln" data-open={open}>
      <span
        className="lt"
        role="button"
        tabIndex={0}
        aria-pressed={open}
        title="눌러서 주석 달기"
        onClick={onOpen}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          onOpen();
        }}
      >
        <Rich text={body} />
      </span>
      <Rich text={(text.match(/\[\[\w+\]\]/g) ?? []).join("")} />
      {related}
      {memo && <q>내 주석: {memo}</q>}
      <Added list={adds} to={to} />
    </div>
  );
}

function MemoForm({ before, onSave, onClose }: { before: string; onSave: (text: string) => Promise<string | null>; onClose: () => void }) {
  const [text, setText] = useState(before);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <form
      className="foot"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        const failed = await onSave(text);
        if (!failed) return;
        setSaving(false);
        setError(failed);
      }}
    >
      <ChatButton placed />
      <label htmlFor="memo">고른 줄에 주석 달기</label>
      <textarea id="memo" autoFocus maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="강의에서 들은 내용, 헷갈리는 점" />
      {error && <p role="alert">{error}</p>}
      <div className="row">
        <button type="button" className={secondary} onClick={onClose}>
          닫기
        </button>
        <button type="submit" className={primary} disabled={saving || text.trim() === before}>
          {before && !text.trim() ? "지우기" : "저장"}
        </button>
      </div>
    </form>
  );
}

const ox = clsx(buttonClass(), "min-h-30! flex-1 text-[44px]");

/** onEnd: 마지막 문제 뒤에 처음으로 돌아가지 않고 할 것 */
function Quiz({ quiz, onSolve, onEnd, endText }: { quiz: NoteQuiz[]; onSolve: (id: string) => void; onEnd?: () => void; endText: string }) {
  const [at, setAt] = useKept("quiz", 0);
  const [said, setSaid] = useKept<boolean | null>("said", null);
  const q = quiz[at];
  if (!q) return <p className="tag">퀴즈가 아직 없어요.</p>;
  return (
    <>
      <p className="tag">
        {at + 1} / {quiz.length}
        {q.questionId && `, ${roundOf(q.questionId)} 선택지`}
      </p>
      <div>
        <p className="tag">{q.about}</p>
        <h2>{q.text}</h2>
      </div>
      {said === null ? (
        <div className="row">
          <button type="button" className={ox} aria-label="맞다" onClick={() => setSaid(true)}>
            O
          </button>
          <button type="button" className={ox} aria-label="아니다" onClick={() => setSaid(false)}>
            X
          </button>
        </div>
      ) : (
        <div className="card" role="status">
          <p className={`verdict ${said === q.truth ? "ok" : "no"}`}>{said === q.truth ? "맞았어요" : "아쉬워요"}</p>
          <p>
            정답은 {q.truth ? "O" : "X"}. {q.why}
          </p>
          <div className="row">
            {q.questionId && (
              <button type="button" className={secondary} onClick={() => onSolve(q.questionId)}>
                이 문제 풀기
              </button>
            )}
            <button
              type="button"
              className={primary}
              onClick={() => {
                if (at + 1 === quiz.length && onEnd) return onEnd();
                setAt((at + 1) % quiz.length);
                setSaid(null);
              }}
            >
              {at + 1 < quiz.length ? "다음" : onEnd ? endText : "처음부터"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
