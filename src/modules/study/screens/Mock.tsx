import clsx from "clsx";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import type { Role } from "@/lib/role";
import { api, reason, watchAdds } from "../client";
import { clock, FLOOR, gradeMock, limitOf, PASS } from "../lastWeek";
import { go, leave, useKept } from "../nav";
import { useStudy } from "../StudyApp";
import type { Mock, MockPart, Picks, Question } from "../types";
import { Bar, Failed, Head, Icon, primary, secondary } from "../ui";
import { Box, Card } from "./Solve";

/** 모의고사: 한 벌의 결과(#mock-1), 한 교시 풀기(#mock-1-2), 틀린 문제 해설(#wrong-1) */

const Back = () => (
  <button type="button" className="ic back" aria-label="뒤로" onClick={leave}>
    <Icon as={ChevronLeft} />
  </button>
);

/** 한 벌을 받아 온다. late: 기기의 시계가 서버보다 늦은 만큼(ms) */
function useMock(no: number) {
  const [found, setFound] = useState<{ mock: Mock; late: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const take = useCallback((mock: Mock) => {
    setFound({ mock, late: Date.parse(mock.now) - Date.now() });
    setError(null);
  }, []);
  const load = useCallback(() => api.mock(no).then(take, (e: unknown) => setError(reason(e))), [no, take]);
  useEffect(() => void load(), [load]);
  return { mock: found?.mock ?? null, late: found?.late ?? 0, error, load, take };
}

/** 문제를 열 개씩 이어 받는다. 받다 끊기면 조금 뒤에 다시 */
function useQuestions(ids: string[]) {
  const [questions, setQuestions] = useState<Record<string, Question>>({});
  const [tries, setTries] = useState(0);
  const wanted = ids.filter((id) => !questions[id]).slice(0, 10).join(",");
  useEffect(() => {
    if (!wanted) return;
    let stale = false;
    let timer: ReturnType<typeof setTimeout>;
    api.questions(wanted.split(",")).then(
      (found) => !stale && setQuestions((all) => ({ ...all, ...Object.fromEntries(found.map((q) => [q.id, q])) })),
      () => !stale && (timer = setTimeout(() => setTries((n) => n + 1), 4000)),
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [wanted, tries]);
  useEffect(
    () =>
      watchAdds((to, change) => {
        if ("questionId" in to) setQuestions((all) => (all[to.questionId] ? { ...all, [to.questionId]: { ...all[to.questionId], adds: change(all[to.questionId].adds) } } : all));
      }),
    [],
  );
  return { questions, setQuestions, failed: tries > 0 };
}

/* ───────── 결과 ───────── */

export function MockView({ no }: { no: number }) {
  const { overview, refresh } = useStudy();
  const { mock, error, load } = useMock(no);
  useEffect(() => void refresh(), [refresh]);
  if (!mock)
    return (
      <main aria-busy={!error}>
        <Head back={<Back />} title={`모의고사 ${no}회`} />
        {error && <Failed message={error} onRetry={load} />}
      </main>
    );
  const { periods, weak, wrong, right, size } = gradeMock(mock);
  const left = [...new Set(overview.subjects.map((s) => s.period))].sort().filter((p) => !periods.some((x) => x.period === p));
  const failed = periods.filter((p) => p.failed);
  const passed = !left.length && !failed.length && right >= size * PASS;
  return (
    <main>
      <div className="cols">
        <div>
          <Head back={<Back />} over={`모의고사 ${no}회`} title={size ? `${size}문제 중 ${right}개 맞음` : "아직 본 교시가 없어요"} />
          {size > 0 && (
            <div className="card">
              {periods.map((p) => (
                <div key={p.period}>
                  <div className="row sp part">
                    <span>{p.period}교시</span>
                    <small>
                      {p.size}문제 중 {p.right}개{p.over > 0 && `, 시간을 ${p.over}분 넘김`}
                    </small>
                  </div>
                  <Bar value={p.right} max={p.size} mark={FLOOR * 100} label={`${p.period}교시 ${p.size}문제 중 ${p.right}개, 과락선은 ${Math.ceil(p.size * FLOOR)}개`} />
                </div>
              ))}
              {failed.length > 0 && <p>{failed.map((p) => `${p.period}교시`).join(", ")}는 과락이에요. 교시마다 40%는 맞혀야 해요.</p>}
              {!left.length && !failed.length && <p>{passed ? `합격선 ${Math.ceil(size * PASS)}개를 넘었어요.` : `합격선 ${Math.ceil(size * PASS)}개까지 ${Math.ceil(size * PASS) - right}개 모자라요.`}</p>}
              <small>세 번 푼 문제라 실제 시험보다 높게 나와요.</small>
            </div>
          )}
          <div className="grp">
            {left.length > 0 && (
              <button type="button" className={primary} onClick={() => go(`mock-${no}-${left[0]}`)}>
                {left[0]}교시 보기
              </button>
            )}
            {wrong.length > 0 && (
              <button type="button" className={left.length ? secondary : primary} onClick={() => go(`wrong-${no}`)}>
                틀린 문제 {wrong.length}개 해설 보기
              </button>
            )}
            {size > 0 && (
              <button type="button" className={secondary} onClick={leave}>
                홈으로
              </button>
            )}
          </div>
        </div>
        <div>
          {weak.length > 0 && (
            <section className="grp">
              <h2>많이 틀린 단원</h2>
              <ul className="list">
                {weak.map((w) => {
                  const c = overview.chapters.find((x) => x.subject === w.subject && x.no === w.chapter);
                  return (
                    <li key={`${w.subject}-${w.chapter}`}>
                      <a href={`#${c?.hasNote ? "note" : "chapter"}-${w.subject}-${w.chapter}`}>
                        <span className="g">
                          <span className="name">{c?.title}</span>
                          <small>
                            {overview.subjects.find((s) => s.id === w.subject)?.title}, {w.size}문제 중 {w.wrong}개 틀림
                          </small>
                        </span>
                        <Icon as={ChevronRight} size={20} />
                      </a>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}

/** 틀린 문제를 하나씩, 내가 고른 답과 해설 */
export function MockWrong({ no }: { no: number }) {
  const { mock, error, load } = useMock(no);
  const [pos, setPos] = useKept("wrong", 0);
  const wrong = mock ? gradeMock(mock).wrong : [];
  const { questions, setQuestions, failed } = useQuestions(wrong.slice(pos).map((w) => w.id));
  const now = wrong[pos];
  const question = now && questions[now.id];
  return (
    <>
      <div className="top">
        <button type="button" className="ic" aria-label="그만 보기" onClick={leave}>
          <Icon as={X} />
        </button>
        <Bar value={pos} max={wrong.length} />
        <small>{now && `${pos + 1} / ${wrong.length}`}</small>
      </div>
      {question ? (
        <Card
          key={question.id}
          question={question}
          order={now.order}
          last={pos + 1 === wrong.length}
          given={now.picked}
          at={{ sessionId: "", pos }}
          onMark={(change) => setQuestions((all) => ({ ...all, [question.id]: { ...question, ...change } }))}
          onNext={() => (pos + 1 === wrong.length ? leave() : setPos(pos + 1))}
        />
      ) : (
        <main aria-busy={!error && !mock}>
          {error ? <Failed message={error} onRetry={load} /> : mock && !now ? <p>틀린 문제가 없어요.</p> : failed && <p role="alert">인터넷 연결을 확인해 주세요. 이어지면 저절로 나와요.</p>}
        </main>
      )}
    </>
  );
}

/* ───────── 풀기 ───────── */

export function MockPeriod({ no, period }: { no: number; period: number }) {
  const { overview } = useStudy();
  const { mock, late, error, load, take } = useMock(no);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const part = mock?.parts.find((p) => p.period === period);
  const finished = !!part?.finishedAt;
  useEffect(() => {
    if (finished) go(`mock-${no}`);
  }, [finished, no]);
  if (part && !finished) return <Exam no={no} part={part} late={late} onMock={take} onStale={load} />;
  if (!mock || finished)
    return (
      <main aria-busy={!error}>
        <Head back={<Back />} title={`모의고사 ${no}회`} />
        {error && <Failed message={error} onRetry={load} />}
      </main>
    );
  const subjects = overview.subjects.filter((s) => s.period === period);
  const size = subjects.reduce((n, s) => n + Math.min(25, overview.chapters.filter((c) => c.subject === s.id).reduce((m, c) => m + c.total[0], 0)), 0);
  const begin = async () => {
    setBusy(true);
    setFailure(await api.startMock(no, period).then(take, reason).then((e) => e ?? null));
    setBusy(false);
  };
  return (
    <main>
      <Head back={<Back />} over={`모의고사 ${no}회`} title={`${period}교시`} />
      <div className="card fit">
        <h2>
          {size}문제, {size}분
        </h2>
        <p>{subjects.map((s) => s.title).join(", ")}</p>
        <p>정답과 해설은 채점한 뒤에 나와요. 앞 문제로 돌아가 답을 바꿀 수 있어요.</p>
        <p>누르면 시계가 가고, 나갔다 와도 멈추지 않아요. 고른 답은 남아 있어요.</p>
        {failure && <p role="alert">{failure}</p>}
        <button type="button" className={primary} disabled={busy} onClick={begin}>
          시작하기
        </button>
      </div>
    </main>
  );
}

/* 고른 답은 기기에 먼저 적고 보낸다. 인터넷이 끊겨도 잃지 않는다 */
const keyOf = (who: Role, no: number, period: number) => `study.mock.${who}.${no}-${period}`;
const unsentOf = (key: string): Picks => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}");
  } catch {
    return {};
  }
};

function Exam({ no, part, late, onMock, onStale }: { no: number; part: MockPart; late: number; onMock: (mock: Mock) => void; onStale: () => void }) {
  const { who } = useStudy();
  const { period, ids, orders } = part;
  const key = keyOf(who, no, period);
  const [picks, setPicks] = useState<Picks>(() => ({ ...part.picks, ...unsentOf(key) }));
  const [pos, setPos] = useKept("pos", 0);
  const [sheet, setSheet] = useState(false);
  const [beyond, setBeyond] = useKept("beyond", false);
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const scroll = useRef<HTMLElement>(null);
  const { questions, failed } = useQuestions([...ids.slice(pos), ...ids.slice(0, pos)]);
  const question = questions[ids[pos]];

  const ends = Date.parse(part.startedAt) + limitOf(part);
  const [left, setLeft] = useState(() => ends - Date.now() - late);
  useEffect(() => {
    const timer = setInterval(() => setLeft(ends - Date.now() - late), 500);
    return () => clearInterval(timer);
  }, [ends, late]);

  const send = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      for (let batch = unsentOf(key); Object.keys(batch).length; batch = unsentOf(key)) {
        await api.savePicks(no, period, batch);
        // 보내는 사이 또 바꾼 것은 남겨 둔다
        localStorage.setItem(key, JSON.stringify(Object.fromEntries(Object.entries(unsentOf(key)).filter(([at, p]) => batch[at] !== p))));
      }
    } catch (e) {
      // 다른 기기에서 이미 채점했다
      if (e instanceof ApiError && e.status === 409) {
        localStorage.removeItem(key);
        onStale();
      }
    } finally {
      sending.current = false;
    }
  }, [key, no, period, onStale]);
  useEffect(() => {
    void send();
    const timer = setInterval(send, 20_000);
    window.addEventListener("online", send);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", send);
    };
  }, [send]);

  const pick = (choice: number) => {
    setPicks({ ...picks, [pos]: choice });
    localStorage.setItem(key, JSON.stringify({ ...unsentOf(key), [pos]: choice }));
    void send();
  };
  const move = (to: number) => {
    setPos(to);
    setSheet(false);
    scroll.current?.scrollTo({ top: 0 });
  };
  const grade = async () => {
    setGrading(true);
    try {
      const mock = await api.finishMock(no, period, unsentOf(key));
      localStorage.removeItem(key);
      onMock(mock);
    } catch (e) {
      setError(reason(e));
      setGrading(false);
    }
  };

  const empty = ids.filter((_, i) => picks[i] === undefined).length;
  const over = left <= 0 && !beyond;
  const finish = (
    <>
      {error && <p role="alert">{error}</p>}
      <button type="button" className={primary} disabled={grading} onClick={grade}>
        {over ? "여기까지 채점하기" : "채점하기"}
      </button>
    </>
  );
  return (
    <>
      <div className="top exam">
        <button type="button" className="ic" aria-label="나가기" onClick={leave}>
          <Icon as={X} />
        </button>
        <Bar value={ids.length - empty} max={ids.length} />
        <small role="timer" aria-label="남은 시간">
          {left > 0 ? clock(left) : `${Math.floor(-left / 60_000)}분 넘김`}
        </small>
      </div>
      {over ? (
        <main>
          <h1 tabIndex={-1}>시간이 다 됐어요</h1>
          <div className="grp fit">
            <p>실제 시험이라면 여기까지예요.{empty > 0 && ` 아직 안 고른 문제가 ${empty}개 있어요.`}</p>
            {finish}
            <button type="button" className={secondary} disabled={grading} onClick={() => setBeyond(true)}>
              시간 넘겨 더 풀기
            </button>
          </div>
        </main>
      ) : sheet ? (
        <main>
          <h1 tabIndex={-1}>답안</h1>
          <div className="grp fit">
            <p>{empty ? `안 고른 문제가 ${empty}개 있어요. 채점하면 틀린 것이 돼요.` : "모두 골랐어요."}</p>
            <div className="cells sheet">
              {ids.map((id, i) => (
                <button key={id} type="button" className={clsx("cell", picks[i] === undefined ? "c0" : "c1")} aria-label={`${i + 1}번, ${picks[i] === undefined ? "안 고름" : `${orders[i].indexOf(picks[i]!) + 1}번 고름`}`} onClick={() => move(i)}>
                  {i + 1}
                </button>
              ))}
            </div>
            {finish}
            <button type="button" className={secondary} onClick={() => setSheet(false)}>
              문제로 돌아가기
            </button>
          </div>
        </main>
      ) : (
        <div className="solve">
          <main ref={scroll} aria-busy={!question}>
            <span className="tag">
              {period}교시 {pos + 1}번
            </span>
            {question ? (
              <>
                <h1 className="q" tabIndex={-1}>
                  {question.stem}
                </h1>
                {question.box && <Box text={question.box} />}
                <ol className="opts">
                  {orders[pos].map((choice, i) => (
                    <li key={choice}>
                      <button type="button" className="opt" aria-pressed={picks[pos] === choice} onClick={() => pick(choice)}>
                        <em>{i + 1}</em>
                        <span>{question.choices[choice]}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              failed && <p role="alert">인터넷 연결을 확인해 주세요. 이어지면 저절로 나와요.</p>
            )}
          </main>
          <div className="foot">
            <button type="button" className="quiet" onClick={() => setSheet(true)}>
              답안 보기, {ids.length - empty} / {ids.length}
            </button>
            <div className="row">
              <button type="button" className={secondary} disabled={!pos} onClick={() => move(pos - 1)}>
                이전
              </button>
              <button type="button" className={primary} onClick={() => (pos + 1 === ids.length ? setSheet(true) : move(pos + 1))}>
                {pos + 1 === ids.length ? "답안 보기" : "다음"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
