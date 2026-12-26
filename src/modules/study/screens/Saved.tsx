import { useEffect, useState } from "react";
import { api, reason } from "../client";
import { useKept } from "../nav";
import { chapterTitle, useStudy } from "../StudyApp";
import type { Favorite } from "../types";
import { Dropdown, Failed, Head, Seg, primary } from "../ui";
import { StarButton } from "./Solve";

const SORTS = [
  [0, "최근 담은 순"],
  [1, "단원 순"],
  [2, "자주 나온 순"],
] as const;

export function Saved() {
  const { overview, start, starting, exam } = useStudy();
  const [all, setAll] = useState<Favorite[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [subject, setSubject] = useKept("subject", 0);
  const [sort, setSort] = useKept("sort", 0);
  const [only, setOnly] = useKept<"all" | "wrong">("only", "all");
  useEffect(() => {
    let stale = false;
    api.favorites().then(
      (found) => !stale && (setAll(found), setError(null)),
      (e: unknown) => !stale && setError(reason(e)),
    );
    return () => void (stale = true);
  }, [attempt]);

  const list = (all ?? []).filter((f) => (!subject || f.subject === subject) && (only === "all" || f.wrong));
  if (sort === 1) list.sort((a, b) => a.subject - b.subject || a.chapter - b.chapter);
  if (sort === 2) list.sort((a, b) => b.freq - a.freq);

  const remove = (f: Favorite) => {
    setAll(all!.filter((x) => x.id !== f.id));
    api.favorite(f.id, false).catch((e: unknown) => {
      setAll(all);
      setError(reason(e));
    });
  };

  return (
    <>
      <main>
        <div className="cols side">
          <div>
            <Head title="즐겨찾기" />
            <div className="two">
              <Dropdown label="과목" options={[[0, "전체 과목"], ...overview.subjects.map((s) => [s.id, s.title] as const)]} value={subject} onChange={setSubject} />
              <Dropdown label="정렬" options={exam ? SORTS.slice(0, 2) : SORTS} value={sort} onChange={setSort} />
            </div>
            <Seg
              label="못 맞힌 문제만 볼지"
              options={[
                ["all", "전체"],
                ["wrong", "못 맞힌 문제만"],
              ]}
              value={only}
              onChange={setOnly}
            />
          </div>
          <div>
            {error && <Failed message={error} onRetry={() => setAttempt(attempt + 1)} />}
            {list.length > 0 ? (
              <ul className="list">
                {list.map((f) => (
                  <li key={f.id} className="sv">
                    <button type="button" className="it" disabled={starting} onClick={() => start({ from: "ids", ids: [f.id] })}>
                      <span>
                        <span className="name">{f.stem}</span>
                        <small>
                          {chapterTitle(overview, f).subject} {f.chapter}장{exam === 0 && `, 5회 중 ${f.freq}회 출제`}{f.wrong && (f.unknown ? ", 몰랐던 문제" : ", 틀렸던 문제")}
                        </small>
                      </span>
                    </button>
                    <StarButton on onClick={() => remove(f)} />
                  </li>
                ))}
              </ul>
            ) : (
              all && (
                <div className="card">
                  <p>{all.length ? "이 조건에 맞는 문제가 없어요." : "아직 담은 문제가 없어요. 문제를 풀다가 별을 누르면 여기에 모여요."}</p>
                </div>
              )
            )}
          </div>
        </div>
      </main>
      {list.length > 0 && (
        <div className="foot">
          <button type="button" className={primary} disabled={starting} onClick={() => start({ from: "ids", ids: list.map((f) => f.id) })}>
            {list.length}문제 풀기
          </button>
        </div>
      )}
    </>
  );
}
