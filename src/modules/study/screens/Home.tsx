import { Check, ChevronRight } from "lucide-react";
import { useSyncExternalStore } from "react";
import { MAIN_EXAM } from "../exams";
import { countIn, daysLeft, percent, weakest } from "../logic";
import { PLAN_ENDS } from "../plan";
import { go } from "../nav";
import { useStudy } from "../StudyApp";
import { EXAM } from "../lastday";
import { Bar, Dropdown, Head, Icon, primary, secondary } from "../ui";
import { LastDayCard } from "./LastDay";
import { PlanCard } from "./Plan";
import { ScoreCard } from "./Progress";

const never = () => () => {};

/** 올린 시험이 있을 때만 나온다 */
export function ExamPicker() {
  const { overview, exam, switchExam } = useStudy();
  if (!overview.exams.length) return null;
  return <Dropdown label="시험" options={[[0, MAIN_EXAM] as const, ...overview.exams.map((e) => [e.no, e.title] as const)]} value={exam} onChange={switchExam} />;
}

export function Home() {
  const { overview, start, starting, exam } = useStudy();
  const left = useSyncExternalStore(
    never,
    () => daysLeft(new Date()),
    () => null,
  );
  const { current, due, chapters, subjects, plan, today } = overview;
  const wrong = countIn(chapters, { kind: "all" }, 0, "wrong");
  const [all, seen] = [countIn(chapters, { kind: "all" }, 0, "total"), chapters.reduce((n, c) => n + c.seen, 0)];
  const weak = weakest(chapters);
  const quiz = chapters.find((c) => c.hasNote);

  const todo: { title: string; about: string; run?: () => void }[] = [
    ...(plan && current ? [{ title: "풀던 문제 이어서", about: `${current.size}문제 중 ${current.pos + 1}번째`, run: () => go(`solve-${current.id}`) }] : []),
    ...(plan ? [] : [{ title: "다시 볼 문제", about: due ? `오늘 ${due}문제` : "오늘은 없어요", run: due ? () => start({ from: "due" }) : undefined }]),
    ...(wrong ? [{ title: "못 맞힌 문제 풀기", about: `모두 ${wrong}문제`, run: () => start({ from: "pick", scope: { kind: "all" }, freq: 0, first: "wrong", count: Math.min(wrong, 10) }) }] : []),
    ...(weak[0]
      ? [
          {
            title: "약한 단원 풀기",
            about: weak[0].title,
            run: () => start({ from: "pick", scope: { kind: "chapter", subject: weak[0].subject, chapter: weak[0].no }, freq: 0, first: "new", count: 5 }),
          },
        ]
      : []),
    ...(plan && today > PLAN_ENDS && today <= EXAM ? [{ title: "모의고사 보기", about: "실제 시험처럼 세 교시", run: () => go("mock-1") }] : []),
    ...(quiz && !plan ? [{ title: "정리 노트 보기", about: quiz.title, run: () => go(`note-${quiz.subject}-${quiz.no}`) }] : []),
    ...(overview.books ? [{ title: "책 읽기", about: `${overview.books}권`, run: () => go("books") }] : []),
  ];

  return (
    <main>
      <div className="cols">
        <div>
          <ExamPicker />
          {exam > 0 && <Head big over="지금까지 푼 문제" title={`${all}문제 중 ${seen}개`} />}
          {exam === 0 && (
            <>
              <Head big over="1월 16일 토요일 시험" title={left === null ? "" : left > 0 ? `${left}일 남았어요` : left === 0 ? "오늘이에요" : "수고했어요"} />
              <LastDayCard />
              <PlanCard />
            </>
          )}
          {!plan && all > 0 && (
            <div className="card">
              <div>
                <small>{current ? "풀던 문제" : "바로 시작"}</small>
                <h2>{current ? `${current.size}문제 중 ${current.pos + 1}번째` : exam ? `안 푼 문제부터 ${Math.min(5, all)}문제` : "자주 나온 유형 5문제"}</h2>
              </div>
              {current && <Bar value={current.pos} max={current.size} />}
              <button
                type="button"
                className={!exam && today <= EXAM ? secondary : primary}
                disabled={starting}
                onClick={() => (current ? go(`solve-${current.id}`) : start({ from: "pick", scope: { kind: "all" }, freq: exam ? 0 : 3, first: "new", count: 5 }))}
              >
                {current ? "이어서 풀기" : "바로 풀기"}
              </button>
            </div>
          )}
          {todo.length > 0 && (
            <section className="grp">
              <h2>{plan ? "그 밖에" : "오늘 할 것"}</h2>
              <ul className="list">
                {todo.map((t) => (
                  <li key={t.title}>
                    <button type="button" className="it" disabled={!t.run || starting} onClick={t.run}>
                      <span className="g">
                        <span className="name">{t.title}</span>
                        <small>{t.about}</small>
                      </span>
                      <Icon as={t.run ? ChevronRight : Check} size={20} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <div>
          <ScoreCard />
          {weak.length > 0 && (
            <section className="grp wide">
              <h2>약한 단원</h2>
              <ul className="list">
                {weak.slice(0, 3).map((c) => (
                  <li key={`${c.subject}-${c.no}`}>
                    <a href={`#chapter-${c.subject}-${c.no}`}>
                      <span className="g">
                        <span className="name">{c.title}</span>
                        <small>{subjects.find((s) => s.id === c.subject)?.title}</small>
                      </span>
                      {percent(c)}%
                      <Icon as={ChevronRight} size={20} />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
