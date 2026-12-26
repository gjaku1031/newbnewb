import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { countIn, subjectIn } from "../logic";
import { useStudy } from "../StudyApp";
import type { First, Freq, Scope } from "../types";
import { Dropdown, Head, Icon, Seg, primary } from "../ui";

const SCOPES = [
  ["all", "전체 섞기"],
  ["subject", "과목별"],
  ["chapter", "단원별"],
] as const;
const FREQ_TEXT: [Freq, string, string][] = [
  [0, "전체", "책에 있는 모든 기출"],
  [3, "자주", "최근 5회 시험 중 3회 이상 나온 유형"],
  [4, "매우 자주", "최근 5회 시험 중 4회 이상 나온 유형"],
];
const FIRSTS: [First, string][] = [
  ["new", "안 푼 문제"],
  ["wrong", "못 맞힌 문제"],
  ["mix", "골고루"],
];

/** 다른 화면에 갔다 와도 고른 것이 남게 */
let last = { kind: "all" as Scope["kind"], subject: 1, chapter: 1, freq: 0 as Freq, first: "new" as First, count: 5 };

export function Pick() {
  const { overview, start, starting, exam } = useStudy();
  const [p, setP] = useState(() => {
    // 시험을 바꿨으면 고른 것이 없는 과목일 수 있다
    const subject = subjectIn(overview, last.subject);
    return subject === last.subject ? last : { ...last, subject, chapter: overview.chapters.find((c) => c.subject === subject)!.no, freq: 0 as Freq };
  });
  const set = (change: Partial<typeof last>) => setP((last = { ...p, ...change }));
  const chapters = overview.chapters.filter((c) => c.subject === p.subject);

  const scope: Scope = p.kind === "all" ? { kind: "all" } : p.kind === "subject" ? { kind: "subject", subject: p.subject } : { kind: "chapter", subject: p.subject, chapter: p.chapter };
  const total = countIn(overview.chapters, scope, p.freq, p.first === "wrong" ? "wrong" : "total");
  const count = Math.min(p.count, total);
  const least = count <= Math.min(5, total);
  const most = count >= total;

  return (
    <>
      <main>
        <div className="cols">
          <div>
            <Head title="어떤 문제를 풀까요?" />
            <section className="grp">
              <h2>범위</h2>
              <Seg label="범위" options={SCOPES} value={p.kind} onChange={(kind) => set({ kind })} />
            </section>
            {p.kind !== "all" && (
              <section className="grp">
                <h2>{p.kind === "subject" ? "과목" : "과목과 단원"}</h2>
                <Dropdown
                  label="과목"
                  options={overview.subjects.map((s) => [s.id, s.title])}
                  value={p.subject}
                  onChange={(subject) => set({ subject, chapter: overview.chapters.find((c) => c.subject === subject)!.no })}
                />
                {p.kind === "chapter" && <Dropdown label="단원" options={chapters.map((c) => [c.no, `${c.no}장 ${c.title}`])} value={p.chapter} onChange={(chapter) => set({ chapter })} />}
              </section>
            )}
            {exam === 0 && <section className="grp">
              <h2>출제 빈도</h2>
              <Seg label="출제 빈도" options={FREQ_TEXT.map(([v, t]) => [v, t] as const)} value={p.freq} onChange={(freq) => set({ freq })} />
              <small role="status">{FREQ_TEXT.find(([v]) => v === p.freq)![2]}</small>
            </section>}
          </div>
          <div>
            <section className="grp">
              <h2>먼저 낼 문제</h2>
              <Seg label="먼저 낼 문제" options={FIRSTS} value={p.first} onChange={(first) => set({ first })} />
            </section>
            <section className="grp">
              <div className="row sp">
                <h2 className="lb">문제 수</h2>
                <small>전체 {total}문제</small>
              </div>
              <div className="step">
                <button type="button" aria-label="5문제 줄이기" aria-disabled={least} onClick={() => !least && set({ count: Math.max(5, Math.ceil(count / 5) * 5 - 5) })}>
                  <Icon as={Minus} />
                </button>
                <p role="status">
                  <b>{count}</b>문제{total > 0 && most && <span>최대</span>}
                </p>
                <button type="button" aria-label="5문제 늘리기" aria-disabled={most} onClick={() => !most && set({ count: count + 5 })}>
                  <Icon as={Plus} />
                </button>
              </div>
            </section>
          </div>
        </div>
      </main>
      <div className="foot">
        <button type="button" className={primary} disabled={!count || starting} onClick={() => start({ from: "pick", scope, freq: p.freq, first: p.first, count })}>
          {count ? `${count}문제 시작` : p.first === "wrong" ? "못 맞힌 문제가 없어요" : "조건에 맞는 문제가 없어요"}
        </button>
      </div>
    </>
  );
}
