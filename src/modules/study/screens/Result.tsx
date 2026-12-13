import { useEffect, useState } from "react";
import { api } from "../client";
import { kindOf, leave } from "../nav";
import { useStudy } from "../StudyApp";
import type { Question, Session } from "../types";
import { Head, primary, secondary } from "../ui";
import { MarathonNext } from "./Marathon";
import { NextStep } from "./Plan";

const SHOWN = 20;
/** 들어온 화면마다 나가는 버튼의 글 */
const BACK: Record<string, string> = { pick: "새로 고르기", saved: "즐겨찾기로 돌아가기", note: "노트로 돌아가기", chapter: "단원으로 돌아가기", marathon: "칸 보기" };

export function Result({ session }: { session: Session }) {
  const { start, starting, trail, refresh } = useStudy();
  // 이 묶음까지 센 것을 다시 받아야 다음 걸음을 안다
  const inPlan = !!session.step;
  const [counted, setCounted] = useState(false);
  useEffect(() => {
    if (inPlan) void refresh().then(() => setCounted(true));
  }, [inPlan, refresh]);
  const { results } = session;
  const again = results.filter((r) => !r.ok || r.unsure);
  const [stems, setStems] = useState<Record<string, Question>>({});
  const ids = again.slice(0, SHOWN).map((r) => r.id).join(",");
  useEffect(() => {
    if (!ids) return;
    let stale = false;
    // 제목을 못 받아도 결과와 다시 풀기는 쓸 수 있다
    api.questions(ids.split(",")).then(
      (found) => !stale && setStems(Object.fromEntries(found.map((q) => [q.id, q]))),
      () => {},
    );
    return () => void (stale = true);
  }, [ids]);

  return (
    <main>
      <div className="cols">
        <div>
          <Head big over="끝났어요" title={`${results.length}문제 중 ${results.filter((r) => r.ok).length}개 맞음`} />
          <div className="grp">
            {session.step === "marathon" ? <MarathonNext ready={counted} /> : inPlan && <NextStep ready={counted} />}
            {again.length > 0 && session.step !== "marathon" && (
              <button type="button" className={inPlan ? secondary : primary} disabled={starting} onClick={() => start({ from: "ids", ids: again.map((r) => r.id) })}>
                이 문제만 다시 풀기
              </button>
            )}
            <button type="button" className={again.length || inPlan ? secondary : primary} onClick={leave}>
              {BACK[kindOf(trail.at(-2))] ?? "홈으로"}
            </button>
          </div>
        </div>
        <div>
          {again.length > 0 && (
            <section className="grp">
              <h2>못 맞혔거나 헷갈린 문제 {again.length}개</h2>
              <ul className="list">
                {again.slice(0, SHOWN).map((r) => (
                  <li key={r.id}>
                    <div className="it">
                      <span>
                        {stems[r.id]?.stem ?? "…"}
                        <br />
                        <small>{r.ok ? "맞았지만 헷갈림" : r.unknown ? "모름" : "틀림"}</small>
                      </span>
                    </div>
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
