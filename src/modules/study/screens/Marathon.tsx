import { useStudy } from "../StudyApp";
import { primary, secondary } from "../ui";

/** 무한 마라톤: 틀린 문제를 자주, 맞힌 문제를 사이사이 섞어 끝없이 낸다. 고르는 규칙은 worker/study/lastWeek.ts */

/** 홈의 카드 */
export function MarathonCard({ quiet }: { quiet?: boolean }) {
  const { overview, start, starting } = useStudy();
  const { wrong, tried } = overview.marathon;
  if (!tried) return null;
  return (
    <div className="card">
      <div>
        <small>무한 마라톤</small>
        <h2>{wrong ? `아직 틀리는 문제 ${wrong}개` : "틀리는 문제가 없어요"}</h2>
      </div>
      <p>틀린 문제가 더 자주 나오고 맞힌 문제도 섞여 나와요. 하고 싶은 만큼 해요.</p>
      <button type="button" className={quiet ? secondary : primary} disabled={starting} onClick={() => start({ from: "marathon" })}>
        시작하기
      </button>
    </div>
  );
}

/** 한 묶음을 풀고 난 결과 화면에서 */
export function MarathonNext({ ready }: { ready: boolean }) {
  const { overview, start, starting } = useStudy();
  return (
    <>
      {ready && <p>아직 틀리는 문제 {overview.marathon.wrong}개</p>}
      <button type="button" className={primary} disabled={starting} onClick={() => start({ from: "marathon" })}>
        계속 풀기
      </button>
    </>
  );
}
