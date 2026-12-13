import { Check, ChevronLeft } from "lucide-react";
import { useState } from "react";
import { api, reason } from "../client";
import { EVE } from "../lastday";
import { go, leave } from "../nav";
import { useStudy } from "../StudyApp";
import type { Hard } from "../types";
import { Bar, Head, Icon, primary, secondary } from "../ui";

/** 어려운 문제 마라톤: 틀리거나 모르거나 헷갈린 문제를 모든 칸이 '완료'가 될 때까지 다시 낸다 */

const STATES = ["아직", "한 번 맞힘", "완료"];
const of = (hard: Hard, state: number) => hard.cells.filter((c) => c === state).length;
/** 지금 판을 다 칠했는지 (아직 판이 없을 때도) */
const boardDone = (hard: Hard) => of(hard, 2) === hard.cells.length;

/** 열 문제를 여는 버튼 */
function Lap({ quiet }: { quiet?: boolean }) {
  const { overview, start, starting } = useStudy();
  const { hard } = overview;
  if (hard.done === hard.all) return null;
  return (
    <button type="button" className={quiet ? secondary : primary} disabled={starting} onClick={() => start({ from: "marathon" })}>
      {!hard.board ? "시작하기" : boardDone(hard) ? "다음 판 시작" : of(hard, 0) === hard.cells.length ? "10문제 풀기" : "이어서 10문제"}
    </button>
  );
}

const Progress = ({ hard }: { hard: Hard }) => (
  <div>
    <div className="row sp part">
      <span>이번 판</span>
      <small>
        {hard.cells.length}칸 중 {of(hard, 2)}칸 완료
      </small>
    </div>
    <Bar value={of(hard, 2)} max={hard.cells.length} />
  </div>
);

/** 홈의 카드 */
export function MarathonCard({ quiet }: { quiet?: boolean }) {
  const { hard } = useStudy().overview;
  if (!hard.all) return null;
  return (
    <div className="card">
      <div>
        <small>어려운 문제 마라톤</small>
        <h2>{hard.done === hard.all ? `${hard.all}문제를 모두 완료했어요` : `${hard.all}문제 중 ${hard.done}문제 완료`}</h2>
      </div>
      {hard.board > 0 && <Progress hard={hard} />}
      <Lap quiet={quiet} />
      <button type="button" className="quiet" onClick={() => go("marathon")}>
        칸 보기
      </button>
    </div>
  );
}

/** 열 문제를 풀고 난 결과 화면에서 */
export function MarathonNext({ ready }: { ready: boolean }) {
  const { hard } = useStudy().overview;
  if (!ready)
    return (
      <button type="button" className={primary} disabled>
        칸을 칠하는 중
      </button>
    );
  return (
    <>
      <Progress hard={hard} />
      {boardDone(hard) && (
        <p className="row">
          <Icon as={Check} />
          {hard.done === hard.all ? "모두 완료했어요." : "이번 판을 다 칠했어요."}
        </p>
      )}
      <Lap />
    </>
  );
}

export function MarathonView() {
  const { overview, refresh } = useStudy();
  const { hard, today } = overview;
  const [error, setError] = useState<string | null>(null);
  const all = hard.all > 0 && hard.done === hard.all;
  return (
    <main>
      <Head
        back={
          <button type="button" className="ic back" aria-label="뒤로" onClick={leave}>
            <Icon as={ChevronLeft} />
          </button>
        }
        title="마라톤"
      />
      <div className="grp fit">
        {!hard.all ? (
          <p>틀리거나 모르거나 헷갈린 문제가 여기 모여요. 아직은 없어요.</p>
        ) : (
          <>
            <p>
              {all ? `어려웠던 ${hard.all}문제를 모두 완료했어요.` : `어려웠던 ${hard.all}문제 중 ${hard.done}문제를 완료했어요. 사이를 두고 두 번 맞히면 완료예요.`}
              {!all && today === EVE && " 오늘은 30문제까지만, 1시간쯤에서 그만해요."}
            </p>
            <Lap />
            {all && (
              <>
                {error && <p role="alert">{error}</p>}
                <button type="button" className={secondary} onClick={async () => (setError(await api.marathonAgain().then(() => null, reason)), refresh())}>
                  한 바퀴 더
                </button>
                <small>모든 칸을 ‘한 번 맞힘’으로 되돌려요.</small>
              </>
            )}
            {hard.board > 0 && (
              <>
                <h2>{hard.board}번째 판</h2>
                <ul className="legend">
                  {STATES.map((name, i) => (
                    <li key={name}>
                      <Cell state={i} />
                      {name} {of(hard, i)}
                    </li>
                  ))}
                </ul>
                <div className="cells" aria-hidden>
                  {hard.cells.map((state, i) => (
                    <Cell key={i} state={state} />
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}

const Cell = ({ state }: { state: number }) => (
  <span className={`cell c${state}`} aria-hidden>
    {state === 2 && <Check size={14} strokeWidth={2.5} />}
  </span>
);
