import clsx from "clsx";
import { Bookmark, BookOpen, Check, Star, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChatButton, useSeen } from "@/components/chat/Chat";
import { Added } from "../Added";
import { api, reason, saveAnswer, watchAdds } from "../client";
import { examOfQuestion } from "../exams";
import { bookLines, placeAdds, renumber, roundOf } from "../logic";
import { go, leave, under } from "../nav";
import { chapterTitle, useStudy } from "../StudyApp";
import { DONT_KNOW, type Answer, type Question, type Session, type SessionResult } from "../types";
import { Bar, CiteList, citesIn, Failed, FigureView, Icon, Rich, Table, Warn, WithCites, primary, secondary } from "../ui";

/** 앞으로 낼 문제를 몇 개씩 미리 받을지 */
const AHEAD = 10;

/** iPad 가로면 해설을 오른쪽 칸에, 폰이면 선택지 아래에 그린다 (study.css의 1000px과 같은 값) */
const WIDE = "(min-width: 1000px)";
const watchWide = (changed: () => void) => {
  const media = matchMedia(WIDE);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
};
const useWide = () => useSyncExternalStore(watchWide, () => matchMedia(WIDE).matches, () => false);

/** session이 없으면(새로 고침, 이어서 풀기) sessionId로 받아 온다 */
export function Solve({ session, sessionId, onChange }: { session: Session | null; sessionId: string; onChange: (session: Session) => void }) {
  const [questions, setQuestions] = useState<Record<string, Question>>({});
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const pos = session?.results.length ?? 0;
  const id = session?.ids[pos];
  const question = id ? questions[id] : undefined;
  const missing = session?.ids.slice(pos, pos + AHEAD).filter((x) => !questions[x]) ?? [];
  // 남은 것이 절반 아래로 줄면 다음 묶음을 받는다
  const wanted = session && (missing.length >= AHEAD / 2 || !question) ? missing.join(",") : "";

  useEffect(() => {
    let stale = false;
    const load = async () => {
      try {
        if (!session) {
          const found = await api.session(sessionId);
          if (!stale) onChange(found);
        } else if (wanted) {
          const found = await api.questions(wanted.split(","));
          if (!stale) setQuestions((all) => ({ ...all, ...Object.fromEntries(found.map((q) => [q.id, q])) }));
        }
        if (!stale) setError(null);
      } catch (e) {
        if (!stale) setError(reason(e));
      }
    };
    void load();
    return () => void (stale = true);
  }, [session, sessionId, wanted, onChange, attempt]);

  useEffect(
    () =>
      watchAdds((to, change) => {
        if ("questionId" in to) setQuestions((all) => (all[to.questionId] ? { ...all, [to.questionId]: { ...all[to.questionId], adds: change(all[to.questionId].adds) } } : all));
      }),
    [],
  );

  // 링크로 바로 연 문제면 그 단원에서 들어온 것으로 친다
  useEffect(() => {
    if (question) under(["progress", `chapter-${question.subject}-${question.chapter}`]);
  }, [question]);

  const size = session?.ids.length ?? 0;
  return (
    <>
      <div className="top">
        <button type="button" className="ic" aria-label="그만 풀기" onClick={leave}>
          <Icon as={X} />
        </button>
        <Bar value={pos} max={size} />
        <small>{size > 0 && `${Math.min(pos + 1, size)} / ${size}`}</small>
      </div>
      {question ? (
        <Card
          key={question.id}
          question={question}
          order={session!.orders[pos]}
          last={pos + 1 === size}
          at={{ sessionId, pos }}
          onMark={(change) => setQuestions((all) => ({ ...all, [question.id]: { ...question, ...change } }))}
          onNext={(result) => {
            onChange({ ...session!, results: [...session!.results, { id: question.id, ...result }] });
            if (pos + 1 === size) go(`result-${sessionId}`);
          }}
        />
      ) : (
        <main aria-busy={!error}>{error && <Failed message={error} onRetry={() => setAttempt(attempt + 1)} />}</main>
      )}
    </>
  );
}

interface CardProps {
  /** 이미 푼 답. 있으면 해설만 보여 준다 (모의고사에서 틀린 문제) */
  given?: number;
  question: Question;
  order: number[];
  last: boolean;
  at: { sessionId: string; pos: number };
  onMark: (change: Partial<Question>) => void;
  onNext: (result: Omit<SessionResult, "id">) => void;
}

export function Card({ question: q, order, last, given, at, onMark, onNext }: CardProps) {
  const { overview, who } = useStudy();
  const wide = useWide();
  const [picked, setPicked] = useState<number | null>(given ?? null);
  const [unsure, setUnsure] = useState(false);
  /** 정답을 확인한 뒤의 답 */
  const [answer, setAnswer] = useState<Answer | null>(() => (given === undefined ? null : { ...at, who, id: "", questionId: q.id, picked: given, unsure: false, ms: 0 }));
  const [started] = useState(() => Date.now());
  const scroll = useRef<HTMLElement>(null);
  const explained = useRef<HTMLHeadingElement>(null);
  const ok = picked === q.answer;
  const unknown = answer?.picked === DONT_KNOW;
  const title = chapterTitle(overview, q);
  const choices = useMemo(() => q.choices.map((text, i) => ({ id: `${i}`, text })), [q.choices]);
  const checked = answer?.picked ?? null;
  useSeen(useMemo(() => ({ name: `${roundOf(q.id)} 문제`, lines: choices, problem: { id: q.id, order, picked: checked } }), [q.id, choices, order, checked]));
  const added = placeAdds(q.adds, choices);
  const to = { questionId: q.id };

  const check = (choice: number | null) => {
    if (choice === null || answer) return;
    // 모르겠다고 한 문제는 '헷갈려요'와 상관없이 다시 나온다
    const made = { ...at, who, id: crypto.randomUUID(), questionId: q.id, picked: choice, unsure: unsure && choice !== DONT_KNOW, ms: Math.min(Date.now() - started, 86_400_000) };
    if (choice === DONT_KNOW) setPicked(null);
    setAnswer(made);
    void saveAnswer(made);
  };
  const toggleUnsure = () => {
    setUnsure(!unsure);
    if (!answer) return;
    const changed = { ...answer, unsure: !unsure };
    setAnswer(changed);
    void saveAnswer(changed);
  };
  const mark = (change: { favorite: boolean } | { reported: boolean }) => {
    onMark(change);
    const back = () => onMark({ favorite: q.favorite, reported: q.reported });
    ("favorite" in change ? api.favorite(q.id, change.favorite) : api.report(q.id, change.reported)).catch(back);
  };

  // 숫자 키로 고르기 (iPad 키보드)
  useEffect(() => {
    if (answer) return;
    const onKey = (e: KeyboardEvent) => {
      const i = Number(e.key) - 1;
      if (!e.metaKey && !e.ctrlKey && order[i] !== undefined) setPicked(order[i]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [answer, order]);

  // 각주 번호는 화면에 나오는 순서: 선택지 설명 → 왜 이 답인지
  const cites = q.detail?.cites ?? {};
  const noted = q.detail ? citesIn([...order.map((i) => q.detail!.choices[i]), ...q.detail.why]) : [];

  const explanation = (
    <section className="ex">
      <h2 tabIndex={-1} ref={explained}>
        {q.detail ? "왜 이 답일까요" : "해설"}
      </h2>
      {q.detail ? (
        <>
          {q.detail.why.map((t, i) => (
            <p key={i}>
              <Rich text={t} />
            </p>
          ))}
          {q.detail.tip && (
            <div className="tip">
              <small>외우기</small>
              <p>{q.detail.tip}</p>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="tag">책의 짧은 해설이에요. 자세한 해설은 준비 중이에요.</p>
          {bookLines(q.explanation, order).map((l, i) => (
            <p key={i}>{l}</p>
          ))}
        </>
      )}
      <Added list={added.rest} to={to} />
      {q.notices.map(
        (n, i) =>
          n.kind === "error" && (
            <Warn key={i} title="책에 오류가 있어 보여요">
              <p>
                <small>책에는</small>
                {renumber(n.book, order)}
              </p>
              <p>
                <small>맞는 내용</small>
                {renumber(n.right, order)}
              </p>
            </Warn>
          ),
      )}
      <CiteList cites={cites} order={noted} />
      {q.notices.map(
        (n, i) =>
          n.kind === "memo" && (
            <p key={i} className="memo">
              <strong>{n.title}</strong>
              {renumber(n.text, order)}
            </p>
          ),
      )}
      {q.detail && q.explanation && (
        <details>
          <summary>책 해설 그대로 보기</summary>
          <div className="bx">
            {bookLines(q.explanation, order).map((l, i) => (
              <p key={i}>{l}</p>
            ))}
          </div>
        </details>
      )}
      <button type="button" className={clsx(secondary, q.reported && "border-accent! bg-accent-soft!")} aria-pressed={q.reported} onClick={() => mark({ reported: !q.reported })}>
        {q.reported ? "이상하다고 표시했어요" : "문제가 이상해요"}
      </button>
    </section>
  );

  return (
    <WithCites cites={cites} order={noted}>
      <div className={answer ? "solve done" : "solve"}>
        <main ref={scroll}>
          <div className="row sp about">
            <span className="tag">
              {title.subject}
              <br />
              {q.chapter}장 {title.chapter}
              <br />
              {roundOf(q.id)}
              {!examOfQuestion(q.id) && (
                <>
                  , 정답률 {q.rate}%<br />
                  최근 5회 중 {q.freq}회 나온 유형
                </>
              )}
            </span>
            <div className="row marks">
              <StarButton on={q.favorite} onClick={() => mark({ favorite: !q.favorite })} />
              {!unknown && given === undefined && (
                <button type="button" className="chip" aria-pressed={unsure} onClick={toggleUnsure}>
                  <Icon as={Bookmark} size={18} />
                  헷갈려요
                </button>
              )}
            </div>
          </div>
          <h1 className="q" tabIndex={-1}>
            {q.stem}
          </h1>
          {q.box && <Box text={q.box} />}
          {q.figures?.map((f, i) => <FigureView key={i} figure={f} />)}
          <ol className="opts">
            {order.map((choice, i) => {
              const state = !answer ? "" : choice === q.answer ? "ok" : choice === picked ? "no" : "";
              const why = q.detail?.choices[choice];
              return answer ? (
                <li key={choice} className={`opt ${state}`}>
                  <em>{i + 1}</em>
                  <div>
                    <p>
                      {q.choices[choice]} {state && <small>{state === "ok" ? "정답" : "내 답"}</small>}
                    </p>
                    {why && (
                      <p className="why">
                        <Rich text={why} />
                      </p>
                    )}
                    <Added list={added.at[choice]} to={to} />
                  </div>
                </li>
              ) : (
                <li key={choice}>
                  <button type="button" className="opt" aria-pressed={choice === picked} onClick={() => setPicked(choice)}>
                    <em>{i + 1}</em>
                    <span>{q.choices[choice]}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          {!answer && (
            <button type="button" className="dunno" onClick={() => check(DONT_KNOW)}>
              모르겠어요
              <small>찍지 않고 해설 보기</small>
            </button>
          )}
          {answer && !wide && explanation}
        </main>
        <div className="foot">
          <ChatButton placed />
          {answer ? (
            <>
              <div className="row sp">
                <p className={clsx("verdict", ok ? "ok" : !unknown && "no")} role="status">
                  <Icon as={ok ? Check : unknown ? BookOpen : X} size={26} />
                  {ok ? "맞았어요" : `정답은 ${order.indexOf(q.answer) + 1}번이에요`}
                </p>
                {!wide && <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    const target = explained.current!;
                    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
                    scroll.current!.scrollBy({ top: target.getBoundingClientRect().top - scroll.current!.getBoundingClientRect().top - 16, behavior: smooth ? "smooth" : "auto" });
                    target.focus({ preventScroll: true });
                  }}
                >
                  해설 보기
                </button>}
              </div>
              {wide && <div className="exs">{explanation}</div>}
              <button type="button" className={primary} onClick={() => onNext(unknown ? { ok, unsure: false, unknown } : { ok, unsure })}>
                {last ? (given === undefined ? "결과 보기" : "다 봤어요") : "다음 문제"}
              </button>
            </>
          ) : (
            <>
              <p className="tag wide">선택지를 고르고 정답을 확인하세요.</p>
              <button type="button" className={primary} disabled={picked === null} onClick={() => check(picked)}>
                정답 확인
              </button>
            </>
          )}
        </div>
      </div>
    </WithCites>
  );
}

export const StarButton = ({ on, onClick }: { on: boolean; onClick: () => void }) => (
  <button type="button" className="ic star" aria-pressed={on} aria-label="즐겨찾기" onClick={onClick}>
    <Icon as={Star} size={26} />
  </button>
);

/** 문제의 보기. 책의 표는 |로 적혀 있다 */
export function Box({ text }: { text: string }) {
  const lines = text.split("\n").filter((l) => l.trim());
  const cells = lines.filter((l) => l.startsWith("|") && !/^\|[\s|:-]+$/.test(l)).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
  const words = lines.filter((l) => !l.startsWith("|"));
  return (
    <>
      {words.length > 0 && (
        <div className="bx">
          {words.map((l, i) => (
            <p key={i}>{l}</p>
          ))}
        </div>
      )}
      {cells.length > 0 && <Table head={cells[0]} rows={cells.slice(1)} />}
    </>
  );
}
