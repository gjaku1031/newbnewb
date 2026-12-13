import { Check, ChevronRight } from "lucide-react";
import { useState } from "react";
import { api, reason } from "../client";
import { agenda, dateName, lateText, PLAN_ENDS, timeText, type Agenda, type Part } from "../plan";
import { EVE } from "../lastday";
import { jump } from "../nav";
import { useStudy } from "../StudyApp";
import type { Chapter, Overview, PlanStep } from "../types";
import { Bar, Icon, primary, secondary } from "../ui";

/** 회독 계획: 홈의 카드와, 다음 할 것을 여는 일 */

const shortName = (title: string) => title.replace(/^사회복지(?=실천|조사|정책|행정|법제)/, "");
const placeName = ({ subjects }: Overview, c: { subject: number; no: number }) => `${shortName(subjects.find((s) => s.id === c.subject)?.title ?? "")} ${c.no}장`;

export function usePlan() {
  const { overview, start } = useStudy();
  const plan = agenda(overview);
  /** 걸음 하나를 연다. 어디서 열었든 X와 뒤로는 홈으로 간다 */
  const run = (step: PlanStep) => {
    if (step.kind === "note" || step.kind === "quiz") jump(`note-${step.subject}-${step.chapter}`);
    else start({ from: "plan", step });
  };
  const nameOf = (step: PlanStep) => {
    if (step.kind === "review") return `다시 볼 문제 ${overview.plan!.review}개`;
    if (step.kind === "mix") return `${step.round}회독 ${step.count}문제`;
    const c = overview.chapters.find((x) => x.subject === step.subject && x.no === step.chapter)!;
    return `${placeName(overview, c)} ${step.kind === "note" ? "노트" : step.kind === "quiz" ? "OX 퀴즈" : `문제 ${c.left}개`}`;
  };
  return { plan, run, nameOf };
}

/** 홈 맨 위. 계획이 없으면 시작하는 카드 */
export function PlanCard() {
  const { overview } = useStudy();
  const { plan } = usePlan();
  if (!plan) return overview.today <= PLAN_ENDS ? <StartCard /> : null;
  return (
    <>
      <Today plan={plan} />
      <Rounds plan={plan} />
    </>
  );
}

function StartCard() {
  const { refresh } = useStudy();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const begin = async () => {
    setBusy(true);
    setError(await api.startPlan().then(() => null, reason));
    await refresh();
    setBusy(false);
  };
  return (
    <div className="card">
      <div>
        <small>회독 계획</small>
        <h2>1월 9일까지 3회독</h2>
      </div>
      <p>처음에는 단원마다 노트, OX 퀴즈, 문제를 하고, 두 번째부터는 문제만 풀어요. 누른 날부터 날마다 할 것이 정해져요.</p>
      {error && <p role="alert">{error}</p>}
      <button type="button" className={primary} disabled={busy} onClick={begin}>
        오늘부터 시작
      </button>
    </div>
  );
}

const SHOWN = 3;

function Today({ plan }: { plan: Agenda }) {
  const { overview, starting } = useStudy();
  const { run, nameOf } = usePlan();
  const [open, setOpen] = useState(false);
  const { next, more, late, due, left, total } = plan;
  const { review, doneToday, round } = overview.plan!;
  if (!more)
    return (
      <div className="card">
        <div>
          <small>회독 계획</small>
          <h2>3회독을 모두 끝냈어요</h2>
        </div>
        <p>남은 날에는 못 맞힌 문제와 약한 단원을 봐요.</p>
      </div>
    );
  const rows = due.flatMap((part): { part: Part; c?: Chapter }[] => (part.chapters.length ? part.chapters.map((c) => ({ part, c })) : [{ part }]));
  const shown = open ? rows : rows.slice(0, SHOWN);
  const behind = lateText(late, overview.today);
  return (
    <section className="card plan" aria-label="오늘 계획">
      <div className="row sp">
        <small>오늘 계획, {due[0]?.round ?? round}회독</small>
        {next && <small>{timeText(plan.minutes)}</small>}
      </div>
      <h2>
        {!left && !review
          ? "오늘 것을 다 했어요"
          : !left
            ? `다시 볼 문제 ${review}개가 남았어요`
            : doneToday
              ? `${total}문제 중 ${doneToday}문제 했어요`
              : late.length
                ? `밀린 것까지 ${total}문제예요`
                : `오늘은 ${total}문제예요`}
      </h2>
      {left > 0 && <Bar value={doneToday} max={total} />}
      {behind && (
        <p className="late">
          {behind}
          {late.length < due.length || late.length > 1 ? " 오래된 것부터 이어서 해요." : " 그것부터 이어서 해요."}
        </p>
      )}
      <button type="button" className={next && overview.today < EVE ? primary : secondary} disabled={starting} onClick={() => run(next ?? more)}>
        <span className="two-line">
          {!next ? "조금 더 하기" : doneToday ? "이어서 하기" : "시작하기"}
          <small>{nameOf(next ?? more)}</small>
        </span>
      </button>
      {next && (
        <ul className="steps">
          {review > 0 && <li>다시 볼 문제 {review}개</li>}
          {shown.map(({ part, c }) => (
            <li key={c ? `${c.subject}-${c.no}` : part.date}>{c ? <ChapterRow chapter={c} part={part} /> : <Day part={part} text={`${part.round}회독 문제 ${part.left}개, 과목 섞어서`} />}</li>
          ))}
        </ul>
      )}
      {rows.length > SHOWN && (
        <button type="button" className="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "접기" : `그다음 ${rows.length - SHOWN}개 더 보기`}
        </button>
      )}
    </section>
  );
}

const dayOf = (part: Part, today: string) => (part.date < today ? `${dateName(part.date)} 것` : null);

function Day({ part, text }: { part: Part; text: string }) {
  const { overview } = useStudy();
  const day = dayOf(part, overview.today);
  return (
    <>
      {text}
      {day && <small>{day}</small>}
    </>
  );
}

function ChapterRow({ chapter: c, part }: { chapter: Chapter; part: Part }) {
  const { overview } = useStudy();
  const whole = c.hasNote && c.left === c.total[0];
  const steps = [whole && `노트${c.noteDone ? " ✓" : ""}`, whole && `OX 퀴즈${c.quizDone ? " ✓" : ""}`, `문제 ${c.left}개`].filter(Boolean).join(" → ");
  const day = dayOf(part, overview.today);
  return (
    <>
      {placeName(overview, c)} {c.title}
      <small>
        {day && `${day}, `}
        {steps}
      </small>
    </>
  );
}

function Rounds({ plan }: { plan: Agenda }) {
  const { overview, refresh } = useStudy();
  const [error, setError] = useState<string | null>(null);
  const { round } = overview.plan!;
  const fresh = round === 1 && !plan.rounds[0].done;
  return (
    <div className="card">
      <h2>1월 9일까지 3회독</h2>
      {plan.rounds.map(({ done, from }, i) => (
        <div key={i}>
          <div className="row sp part">
            <span>{i + 1}회독</span>
            <small>{done === plan.all ? "끝" : done || i + 1 === round ? `${plan.all.toLocaleString()}문제 중 ${done.toLocaleString()}` : `${dateName(from)}부터`}</small>
          </div>
          {(done > 0 || i + 1 === round) && <Bar value={done} max={plan.all} />}
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
      {fresh && (
        <button type="button" className="quiet" onClick={async () => (setError(await api.cancelPlan().then(() => null, reason)), refresh())}>
          계획 시작 취소
        </button>
      )}
    </div>
  );
}

/** 걸음 하나를 끝낸 화면의 '다음'. 방금 한 것이 반영된 뒤에 부른다 */
export function NextStep({ ready }: { ready: boolean }) {
  const { starting } = useStudy();
  const { plan, run, nameOf } = usePlan();
  if (!ready)
    return (
      <button type="button" className={primary} disabled>
        다음 것을 찾는 중
      </button>
    );
  if (!plan?.next)
    return (
      <>
        <p className="row">
          <Icon as={Check} />
          {plan?.more ? "오늘 것을 다 했어요." : "3회독을 모두 끝냈어요."}
        </p>
        {plan?.more && (
          <button type="button" className={secondary} disabled={starting} onClick={() => run(plan.more!)}>
            조금 더 하기
          </button>
        )}
      </>
    );
  return (
    <button type="button" className={primary} disabled={starting} onClick={() => run(plan.next!)}>
      다음: {nameOf(plan.next)}
      <Icon as={ChevronRight} size={20} />
    </button>
  );
}
