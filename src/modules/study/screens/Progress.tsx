import { ChevronLeft } from "lucide-react";
import { useState } from "react";
import { logout } from "@/components/auth/passkeyClient";
import { ENOUGH, level, LEVELS, percent, score } from "../logic";
import { useStudy } from "../StudyApp";
import type { Chapter } from "../types";
import { Bar, Dropdown, Head, Icon } from "../ui";

export function ScoreCard() {
  const { overview } = useStudy();
  const { periods, all, missing } = score(overview.subjects, overview.chapters);
  return (
    <div className="card">
      <div className="row sp">
        <h2>{all === null ? "예상 점수" : `예상 ${all}점`}</h2>
        <small>합격 120점</small>
      </div>
      {periods.map((p) => (
        <div key={p.period}>
          <div className="row sp part">
            <span>{p.period}교시</span>
            <small>{p.points === null ? "더 풀어야 나와요" : `${p.points} / ${p.max}`}</small>
          </div>
          <Bar value={p.points ?? 0} max={p.max} mark={40} label={p.points === null ? `${p.period}교시 점수 없음` : `${p.period}교시 ${p.max}점 중 ${p.points}점, 과락 기준 ${p.max * 0.4}점`} />
        </div>
      ))}
      <small>세로선 아래면 과락{missing > 0 && `. 과목마다 10문제를 풀면 점수가 나와요 (남은 과목 ${missing}개)`}</small>
    </div>
  );
}

/** 다른 화면에 갔다 와도 보던 과목이 남게 */
let last = 1;

export function Progress() {
  const { overview } = useStudy();
  const [subject, setSubject] = useState(last);
  const [error, setError] = useState<string | null>(null);
  const choose = (id: number) => setSubject((last = id));
  return (
    <main>
      <div className="cols side">
        <div>
          <Head title="성취도" />
          <ScoreCard />
          <div className="narrow">
            <Dropdown label="과목" options={overview.subjects.map((s) => [s.id, s.title])} value={subject} onChange={choose} />
          </div>
          <div className="subs wide">
            {overview.subjects.map((s) => (
              <button key={s.id} type="button" aria-pressed={s.id === subject} onClick={() => choose(s.id)}>
                {s.title}
              </button>
            ))}
          </div>
        </div>
        <div>
          <h2 className="wide">{overview.subjects.find((s) => s.id === subject)?.title}</h2>
          <div className="tiles">
            {overview.chapters
              .filter((c) => c.subject === subject)
              .map((c) => (
                <a key={c.no} className={`tile l${level(c)}`} href={`#chapter-${c.subject}-${c.no}`}>
                  <span>
                    {c.no}. {c.title}
                  </span>
                  <b>{LEVELS[level(c)]}</b>
                </a>
              ))}
          </div>
          <button
            type="button"
            className="quiet"
            onClick={async () => {
              const failed = await logout();
              if (failed) setError(failed);
              else window.location.reload();
            }}
          >
            로그아웃
          </button>
          {error && <p role="alert">{error}</p>}
        </div>
      </div>
    </main>
  );
}

export function ChapterView({ chapter: c }: { chapter: Chapter }) {
  const { overview, start, starting } = useStudy();
  const now = level(c);
  return (
    <main>
      <Head
        back={
          <a className="ic back" href="#progress" aria-label="성취도로">
            <Icon as={ChevronLeft} />
          </a>
        }
        over={`${overview.subjects.find((s) => s.id === c.subject)?.title} ${c.no}장`}
        title={c.title}
      />
      <div className="card fit">
        <div className="row sp">
          <h2>{LEVELS[now]}</h2>
          <small>
            푼 {c.seen}문제 중 {c.right}개 맞음
          </small>
        </div>
        <Bar value={percent(c)} max={100} />
        <span>{now ? `정답률 ${percent(c)}%` : `${Math.min(ENOUGH, c.total[0])}문제부터 단계를 매겨요`}</span>
      </div>
      <div className="grp fit">
        <button type="button" className="btn" disabled={starting} onClick={() => start({ from: "pick", scope: { kind: "chapter", subject: c.subject, chapter: c.no }, freq: 0, first: "new", count: Math.min(10, c.total[0]) })}>
          이 단원 {Math.min(10, c.total[0])}문제 풀기
        </button>
        {c.hasNote && (
          <a className="btn sub" href={`#note-${c.subject}-${c.no}`}>
            노트 보기
          </a>
        )}
      </div>
    </main>
  );
}
