import { Check, ChevronLeft, ChevronRight, Undo2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ApiError, get, post } from "@/lib/api";
import type { Role } from "@/lib/role";
import { reason } from "../client";
import { EVE, EXAM, pieces, type LastDay, type Missed } from "../lastday";
import { go, leave, useKept } from "../nav";
import { saveOffline } from "../offline";
import { useStudy } from "../StudyApp";
import { Bar, Dropdown, Failed, Head, Icon, primary, secondary, Seg } from "../ui";

/** 시험 전날과 시험 날의 '이것만 봐'. 외운 줄은 사라지고 남은 것만 다시 본다 */

/** 전날부터 홈 맨 위에. 밀린 것이 있어도 이날은 이것이 먼저다 */
export function LastDayCard() {
  const { overview } = useStudy();
  if (overview.today < EVE || overview.today > EXAM) return null;
  const eve = overview.today === EVE;
  return (
    <div className="card">
      <div>
        <small>{eve ? "시험 전날, 2시간쯤" : "시험 날"}</small>
        <h2>{eve ? "오늘은 이것만 봐요" : "남은 줄만 훑어요"}</h2>
      </div>
      <p>{eve ? "새 문제는 없어요. 읽고 외운 줄은 지워 가요. 다 보면 시험장에서 인터넷 없이도 열려요." : "어제 외웠다고 하지 않은 줄만 남아 있어요."}</p>
      <button type="button" className={primary} onClick={() => go("last")}>
        {eve ? "시작하기" : "보기"}
      </button>
    </div>
  );
}

/* ───────── 외운 줄 ─────────
   시험장에서는 인터넷이 안 될 수 있어 기기에 먼저 적고 나중에 보낸다.
   인터넷 없이 열면 전에 받아 둔 목록이 온다. 그 뒤에 바꾼 줄을 잃지 않게, 목록보다 나중에 저장된 것은 기기에 적은 것을 따른다 */

/** at: 서버에 저장된 때. 아직 못 보냈으면 없다 */
type Marks = Record<string, { on: boolean; at?: string }>;
const keyOf = (who: Role) => `study.learned.${who}`;
const marksOf = (who: Role): Marks => {
  try {
    return JSON.parse(localStorage.getItem(keyOf(who)) ?? "{}");
  } catch {
    return {};
  }
};
const keepMarks = (who: Role, marks: Marks) => localStorage.setItem(keyOf(who), JSON.stringify(marks));

async function sendLearned(who: Role) {
  for (const [line, { on, at }] of Object.entries(marksOf(who))) {
    if (at) continue;
    let saved: string;
    try {
      saved = (await post<{ at: string }>("study/lastday", { line, on })).at;
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 400) return;
      saved = "0"; // 서버가 모르는 줄은 다시 보내지 않는다
    }
    // 보내는 사이 또 바꿨으면 남겨 둔다
    const now = marksOf(who);
    if (now[line]?.on === on) keepMarks(who, { ...now, [line]: { on, at: saved } });
  }
}

/** 받은 목록에 기기에 적은 것을 더하고, 목록에 이미 들어간 것은 기기에서 지운다 */
function merge(who: Role, found: LastDay) {
  const marks = Object.fromEntries(Object.entries(marksOf(who)).filter(([, m]) => !m.at || m.at >= found.at));
  keepMarks(who, marks);
  const learned = new Set(found.learned);
  for (const [line, { on }] of Object.entries(marks)) learned[on ? "add" : "delete"](line);
  return learned;
}

interface Line {
  id: string;
  body: (open: boolean) => React.ReactNode;
}
interface Pack {
  title: string;
  about: string;
  lines: Line[];
}

function Masked({ text, open }: { text: string; open: boolean }) {
  const [seen, setSeen] = useState<number[]>([]);
  return pieces(text).map((p, i) =>
    !p.hidden ? (
      p.text
    ) : open || seen.includes(i) ? (
      <b key={i} className="hl">
        {p.text}
      </b>
    ) : (
      <button key={i} type="button" className="mask" aria-label="가린 낱말 보기" onClick={() => setSeen([...seen, i])}>
        {/* 길이로 답을 짐작하지 않게 늘 같은 너비 */}
        <span aria-hidden>보기</span>
      </button>
    ),
  );
}

function MissedQuestion({ q, open }: { q: Missed; open: boolean }) {
  const [seen, setSeen] = useState(false);
  return (
    <>
      <p>{q.stem}</p>
      {q.box && <p className="box">{q.box}</p>}
      {open || seen ? (
        <p>
          <b className="hl">{q.answer}</b>
          {q.tip && <small>{q.tip}</small>}
        </p>
      ) : (
        <button type="button" className="mask" onClick={() => setSeen(true)}>
          답 보기
        </button>
      )}
    </>
  );
}

function packsOf({ sheet, missed }: LastDay, titleOf: (subject: number) => string): Pack[] {
  return [
    { title: "끝까지 틀린 것", about: "마지막에도 못 맞힌 문제", lines: missed.map((q) => ({ id: `q-${q.id}`, body: (open: boolean) => <MissedQuestion q={q} open={open} /> })) },
    ...(sheet?.subjects ?? []).map((s) => ({
      title: titleOf(s.subject),
      about: "자주 나온 것",
      lines: s.lines.map((l) => ({
        id: l.id,
        body: (open: boolean) => (
          <p>
            <Masked text={l.text} open={open} />
          </p>
        ),
      })),
    })),
    ...(sheet?.tables ?? []).map((t) => ({
      title: t.title,
      about: t.head.join(", "),
      lines: t.rows.map((r) => ({
        id: r.id,
        body: (open: boolean) => (
          <>
            <p>
              {r.cells[0]}: <Masked text={`==${r.cells[1]}==`} open={open} />
            </p>
            {r.cells[2] && <small>{r.cells[2]}</small>}
          </>
        ),
      })),
    })),
  ].filter((p) => p.lines.length);
}

export function LastDayView() {
  const { who, overview } = useStudy();
  const [data, setData] = useState<LastDay | null>(null);
  const [learned, setLearned] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<boolean | null>(null);
  const [at, setAt] = useKept<number | null>("pack", null);
  const [hide, setHide] = useKept<"hide" | "show">("hide", "hide");
  const [last, setLast] = useState<string | null>(null);

  const load = useCallback(
    () =>
      sendLearned(who)
        .then(() => get<LastDay>("study/lastday"))
        .then(
          (found) => {
            setLearned(merge(who, found));
            setData(found);
            setError(null);
            void saveOffline().then(setSaved);
          },
          (e: unknown) => setError(reason(e)),
        ),
    [who],
  );
  useEffect(() => void load(), [load]);
  useEffect(() => {
    const send = () => void sendLearned(who);
    window.addEventListener("online", send);
    return () => window.removeEventListener("online", send);
  }, [who]);

  const mark = (line: string, on: boolean) => {
    keepMarks(who, { ...marksOf(who), [line]: { on } });
    const now = new Set(learned);
    now[on ? "add" : "delete"](line);
    setLearned(now);
    setLast(on ? line : null);
    void sendLearned(who);
  };

  const back = (
    <button type="button" className="ic back" aria-label="뒤로" onClick={leave}>
      <Icon as={ChevronLeft} />
    </button>
  );
  if (!data)
    return (
      <main>
        <Head back={back} title="이것만 봐" />
        {error ? <Failed message={error} onRetry={load} /> : <p className="tag">불러오는 중</p>}
      </main>
    );

  const packs = packsOf(data, (id) => overview.subjects.find((s) => s.id === id)?.title ?? "");
  const leftIn = (p: Pack) => p.lines.filter((l) => !learned.has(l.id));
  const all = packs.reduce((n, p) => n + p.lines.length, 0);
  const left = packs.reduce((n, p) => n + leftIn(p).length, 0);
  // 새로 열면 남은 줄이 있는 첫 묶음부터
  const pack = packs[at ?? packs.findIndex((p) => leftIn(p).length)] ?? packs[0];
  if (!pack)
    return (
      <main>
        <Head back={back} title="이것만 봐" />
        <p>아직 준비 중이에요.</p>
      </main>
    );
  const lines = leftIn(pack);
  // 남은 줄이 있는 다음 묶음. 끝까지 갔으면 앞에서부터
  const here = packs.indexOf(pack);
  const next = [...packs.slice(here + 1), ...packs.slice(0, here)].find((p) => leftIn(p).length);
  const move = (p: Pack) => {
    setAt(packs.indexOf(p));
    setLast(null);
    document.querySelector(".study .screen main")?.scrollTo(0, 0);
  };

  return (
    <main className="lastday">
      <Head back={back} title="이것만 봐" />
      <div className="grp">
        <div className="row sp">
          <span>{left ? `${left}줄 남았어요` : "모두 외웠어요"}</span>
          <small role="status">{saved ? "인터넷 없이도 열려요" : saved === null ? "이 기기에 받는 중" : "인터넷이 있어야 열려요"}</small>
        </div>
        <Bar value={all - left} max={all} />
        <Dropdown label="묶음" value={here} options={packs.map((p, i) => [i, `${p.title} (${leftIn(p).length})`] as const)} onChange={(i) => move(packs[i])} />
        <Seg
          label="낱말 가리기"
          value={hide}
          options={[
            ["hide", "가리고 보기"],
            ["show", "다 보기"],
          ]}
          onChange={setHide}
        />
      </div>
      <section className="grp">
        <h2>{pack.about}</h2>
        {lines.length > 0 ? (
          <ul className="list">
            {lines.map((l) => (
              <li key={`${l.id}-${hide}`} className="it">
                <div className="g">{l.body(hide === "show")}</div>
                <button type="button" className="chip" onClick={() => (setAt(here), mark(l.id, true))}>
                  외웠어요
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="row">
            <Icon as={Check} />이 묶음은 다 외웠어요.
          </p>
        )}
      </section>
      <div className="grp">
        {last && (
          <button type="button" className={secondary} onClick={() => mark(last, false)}>
            <Icon as={Undo2} size={20} />
            방금 지운 줄 되돌리기
          </button>
        )}
        {next && (
          <button type="button" className={primary} onClick={() => move(next)}>
            다음: {next.title}
            <Icon as={ChevronRight} size={20} />
          </button>
        )}
      </div>
    </main>
  );
}
