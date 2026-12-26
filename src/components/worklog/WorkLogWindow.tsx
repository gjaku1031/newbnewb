"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import clsx from "clsx";
import { addDays } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import * as actions from "@/lib/api";
import { fmt } from "@/lib/date";
import { useItems } from "@/lib/itemStore";
import { seoulNow, TODAY } from "@/lib/today";
import { workLogFile, toBase64, type Form } from "@/lib/workLogFile";
import { byTime, clockOf, DAY_END, DAY_START, draftByRule, fileNameOf, guessState, lengthOf, logStateLabel, overlapping, spanOf, STEP, titleOf, toPapers, waitingOf, type LogEntry, type LogSend, type Papers } from "@/lib/workLog";
import { Modal, useKeyboardHeight } from "@/components/Sheet";
import { toast } from "@/components/Toast";
import { Button, IconButton, Pill, smallClass } from "@/components/ui";
import { newClientId } from "@/components/workspace/store";
import { EntryForm } from "./EntryForm";
import { OrderList, stateTone } from "./OrderList";
import { PaperPreview } from "./PaperPreview";
import { SentView } from "./SentView";
import { flush, getLog, loadLog, markSent, orderEntries, putEntry, removeEntry, saveWriter, typeWriter, useWorkLog } from "./store";
import { TimeTable, type Range, type TimeTableHandle } from "./TimeTable";

type Step = 1 | 2 | 3 | 4;
interface Sheet {
  /** 이 기록과 칸반으로 만들었다. 달라지면 다시 만든다 */
  key: string;
  by: "claude" | "rule";
  note: string;
  papers: Papers;
}
/** 창을 닫았다 열어도 고친 미리보기가 남게 (새로고침하면 사라진다) */
const kept = new Map<string, Sheet>();
const clock = () => Date.now();
const minuteNow = () => {
  const now = seoulNow();
  return Number(now.slice(11, 13)) * 60 + Number(now.slice(14, 16));
};
const dayBy = (day: string, n: number) => fmt(addDays(new Date(`${day}T00:00`), n), "yyyy-MM-dd");
const loadForm = async () => (await import("./form.json")).default as Form;

/** 업무일지 작성: 시간표에 적기 → 중요한 순서 → 미리보기 → 나와의 채팅으로 보내기 */
export function WorkLogWindow({ onClose }: { onClose: () => void }) {
  useKeyboardHeight();
  const items = useItems();
  const { days, lost, saving, failed } = useWorkLog();
  const [day, setDay] = useState(TODAY);
  const [step, setStep] = useState<Step>(1);
  const [editing, setEditing] = useState<{ entry: LogEntry; isNew: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(minuteNow);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [asking, setAsking] = useState<AbortController | null>(null);
  const [wait, setWait] = useState<string | null>(null);
  const [needWriter, setNeedWriter] = useState(false);
  const [busy, setBusy] = useState<"send" | "file" | null>(null);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState<LogSend | null>(null);
  const table = useRef<TimeTableHandle>(null);
  /** '다음'을 빠르게 두 번 눌러 그대로 보내지는 일을 막는다 */
  const stepAt = useRef(0);
  /** 결과를 받지 못한 보내기. 다시 누르면 같은 번호로 보내 두 번 나가지 않는다 */
  const unsure = useRef<{ key: string; id: string } | null>(null);
  const alive = useRef(true);

  const log = days[day];
  const entries = log?.entries ?? [];
  const waiting = waitingOf(items);
  const key = JSON.stringify([day, entries, waiting]);
  const isToday = day === TODAY;

  /* ───── 불러오기 ───── */
  const scrollToWork = () => {
    const first = byTime(getLog(day)?.entries ?? [])[0]?.start;
    table.current?.show(first ?? (day === TODAY ? Math.max(9 * 60, minuteNow() - (minuteNow() % 60)) : 9 * 60));
  };
  const afterLoad = useEffectEvent(scrollToWork);
  useEffect(() => {
    let current = true;
    void loadLog(day).then(() => current && afterLoad());
    const again = () => document.visibilityState === "visible" && void loadLog(day);
    document.addEventListener("visibilitychange", again);
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", again);
    };
  }, [day]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(minuteNow()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => () => asking?.abort(), [asking]);

  /* ───── 적기 ───── */
  const open = (entry: LogEntry, isNew: boolean) => {
    setError(null);
    setEditing({ entry, isNew });
  };
  const openNew = ({ start, end }: Range) => open({ id: newClientId("l"), start, end, text: "", state: guessState(day, `${TODAY}T${clockOf(minuteNow())}`, start, end) }, true);
  const cancel = () => {
    setError(null);
    setEditing(null);
  };
  /** 적던 것을 저장한다. 저장할 수 없으면 false */
  const store = () => {
    if (!editing) return true;
    const entry = { ...editing.entry, text: editing.entry.text.trim() };
    if (!entry.text) {
      setError("무엇을 했는지 적어 주세요.");
      return false;
    }
    const other = overlapping(entries, entry.start, entry.end, entry.id);
    if (other) {
      setError(`${spanOf(other)} 업무와 시간이 겹쳐요.`);
      return false;
    }
    cancel();
    const before = entries.find((e) => e.id === entry.id);
    if (JSON.stringify(before) !== JSON.stringify(entry)) putEntry(day, entry);
    return true;
  };
  /** 다른 곳으로 가기 전에. 빈 칸이면 그냥 닫는다 */
  const leave = () => {
    if (editing && !editing.entry.text.trim()) {
      cancel();
      return true;
    }
    return store();
  };
  const goDay = (next: string) => {
    if (leave()) setDay(next);
  };
  const addByTime = () => {
    const last = byTime(entries).at(-1);
    const from = last?.end ?? Math.min(DAY_END - STEP, Math.max(DAY_START, now - (now % STEP)));
    const cells = Array.from({ length: (DAY_END - DAY_START) / STEP }, (_, i) => DAY_START + ((from - DAY_START + i * STEP) % (DAY_END - DAY_START)));
    const start = cells.find((m) => !overlapping(entries, m, m + STEP));
    if (start !== undefined) openNew({ start, end: start + STEP });
  };

  /* ───── 양식에 맞춰 나누기 ───── */
  const keep = (next: Sheet) => {
    kept.set(day, next);
    setSheet(next);
  };
  const byRule = (note: string) => keep({ key, by: "rule", note, papers: toPapers(entries, draftByRule({ entries, waiting }, day)) });
  const divide = async (fresh = false) => {
    const had = kept.get(day);
    if (!fresh && had?.key === key) return setSheet(had);
    setSheet(null);
    setWait(null);
    const controller = new AbortController();
    setAsking(controller);
    try {
      const draft = await actions.askClaude("newb.worklog", { day, entries: entries.map(({ start, end, text, state }) => ({ start, end, text, state })) }, controller.signal, setWait);
      if (controller.signal.aborted) return;
      keep({ key, by: "claude", note: "Claude가 양식에 맞춰 나눴어요. 눌러서 고칠 수 있어요.", papers: toPapers(entries, draft) });
    } catch (e) {
      if (controller.signal.aborted) return;
      console.error("[worklog] 나누기 실패", e);
      byRule("Claude 답을 받지 못해 기본 규칙으로 나눴어요");
    }
    setAsking(null);
  };
  const stopAsking = () => {
    asking?.abort();
    setAsking(null);
  };

  /* ───── 보내기 ───── */
  const makeFile = async () => workLogFile(await loadForm(), { day, writer: log!.writer.trim(), logo: log!.logo, papers: sheet!.papers });
  const send = async () => {
    if (!log?.writer.trim()) {
      setNeedWriter(true);
      setMessage("업무일지의 담당자를 적어 주세요.");
      return;
    }
    setBusy("send");
    setMessage("");
    const sending = JSON.stringify([day, log.writer, sheet!.papers]);
    const id = unsure.current?.key === sending ? unsure.current.id : newClientId("w");
    unsure.current = { key: sending, id };
    try {
      const result = await actions.sendWorkLog({ id, day, text: sheet!.papers.team.trim(), file: { name: fileNameOf(day), content: toBase64(await makeFile()) } });
      // 못 보낸 것이 남았으면 같은 번호로 그것만 다시 보낸다
      if (result.text !== "failed" && result.file !== "failed") unsure.current = null;
      if ([result.text, result.file].includes("sent")) markSent(day, seoulNow());
      if (!alive.current) return toast(result.text === "sent" && result.file === "sent" ? "업무일지를 나와의 채팅으로 보냈어요" : "업무일지를 다 보내지 못했어요. 나와의 채팅을 확인해 주세요.");
      setSent(result);
      setMessage(result.error ?? "");
      setStep(4);
    } catch (e) {
      console.error("[worklog] 보내기 실패", e);
      if (!alive.current) return toast("업무일지를 보낸 결과를 받지 못했어요. 나와의 채팅을 확인해 주세요.");
      setMessage("결과를 받지 못했어요. 다시 누르면 못 보낸 것만 나가요.");
    }
    setBusy(null);
  };
  const download = async () => {
    setBusy("file");
    try {
      const url = URL.createObjectURL(new Blob([(await makeFile()) as Uint8Array<ArrayBuffer>], { type: "application/hwp+zip" }));
      Object.assign(document.createElement("a"), { href: url, download: fileNameOf(day) }).click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      console.error("[worklog] 파일 만들기 실패", e);
      setMessage("파일을 만들지 못했어요. 다시 눌러 주세요.");
    }
    setBusy(null);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(sheet!.papers.team);
      setMessage("과 업무일지를 복사했어요");
    } catch {
      setMessage("복사가 막혀 있어요. 글을 끌어서 복사해 주세요.");
    }
  };

  /* ───── 단계 ───── */
  const go = (next: Step) => {
    stepAt.current = clock();
    setMessage("");
    setNeedWriter(false);
    setStep(next);
  };
  const forward = () => {
    if (clock() - stepAt.current < 500) return;
    if (step === 1 && leave() && getLog(day)?.entries.length) go(2);
    if (step === 2) {
      go(3);
      void divide();
    }
    if (step === 3) void send();
  };
  const back = () => {
    if (step === 3) stopAsking();
    if (step === 4) setSent(null);
    go(step === 4 ? 3 : ((step - 1) as Step));
  };

  const total = entries.reduce((sum, e) => sum + e.end - e.start, 0);
  const undone = sent && (sent.text === "failed" || sent.file === "failed");
  const allSent = sent?.text === "sent" && sent.file === "sent";
  const title = { 1: isToday ? "오늘 한 일" : "한 일", 2: "중요한 순서로 놓아 주세요", 3: "이대로 보낼까요?", 4: allSent ? "보냈어요" : undone ? "다 보내지 못했어요" : "카톡에서 확인해 주세요" }[step];
  const status = failed ? "저장하지 못했어요" : saving ? "저장 중" : log ? "저장됨" : lost === day ? "불러오지 못했어요" : "불러오는 중";
  const wide = step === 1 || step === 3;

  return (
    <Modal
      aria-label="업무일지 작성"
      onClose={() => {
        // 바깥을 눌러 닫아도 적던 것은 남긴다
        leave();
        onClose();
      }}
      className={clsx(
        "fixed w-full overflow-hidden bg-surface open:flex open:flex-col",
        "max-[56.2rem]:inset-x-0 max-[56.2rem]:top-auto max-[56.2rem]:bottom-[var(--kb)] max-[56.2rem]:h-[calc(100dvh-var(--kb)-env(safe-area-inset-top)-12px)] max-[56.2rem]:max-h-none max-[56.2rem]:rounded-t-3xl",
        "min-[56.25rem]:inset-0 min-[56.25rem]:m-auto min-[56.25rem]:h-[min(780px,calc(100dvh-24px))] min-[56.25rem]:rounded-[20px] min-[56.25rem]:border",
        wide ? "min-[56.25rem]:w-[min(1040px,calc(100vw-24px))]" : "min-[56.25rem]:w-[min(620px,calc(100vw-24px))]",
      )}
    >
      <header className="flex items-center justify-between gap-3 px-5 pt-4.5 pb-2.5">
        <h2 className="font-serif text-[22px] leading-snug font-medium">{title}</h2>
        {step < 4 && <span className={clsx(smallClass, "tabular")}>{step} / 3</span>}
      </header>

      {step === 1 && (
        <div className="grid min-h-0 flex-1 min-[56.25rem]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] min-[56.25rem]:divide-x min-[56.25rem]:divide-line">
          <div className="flex min-h-0 flex-col">
            <div className="flex items-center gap-1 px-3 pb-2">
              <IconButton label="전날" onClick={() => goDay(dayBy(day, -1))}>
                <ChevronLeft />
              </IconButton>
              <b className="font-semibold">{fmt(day, "M월 d일 EEEE")}</b>
              <IconButton label="다음 날" onClick={() => goDay(dayBy(day, 1))}>
                <ChevronRight />
              </IconButton>
              <span role="status" className={clsx("ml-auto pr-2 text-[14px]", failed || lost === day ? "font-semibold text-danger" : "text-muted")}>
                {status}
              </span>
              {(failed || (lost === day && !log)) && (
                <Button size="sm" onClick={() => void (failed ? flush() : loadLog(day))}>
                  다시
                </Button>
              )}
            </div>
            {log && !entries.length && !editing && (
              <div className="mx-5 mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-btn bg-accent-soft px-4 py-3">
                <p className="flex-[1_1_200px]">아직 적은 업무가 없어요. 빈 칸을 <span className="pointer-coarse:hidden">아래로</span><span className="pointer-fine:hidden">길게 누른 채</span> 끌어 보세요.</p>
                {log.last && (
                  <Button size="sm" onClick={() => goDay(log.last!)}>
                    {fmt(log.last, "M월 d일 (EEE)")} 일지 열기
                  </Button>
                )}
              </div>
            )}
            <TimeTable
              ref={table}
              entries={entries}
              selected={editing && editing.entry}
              selectedId={editing?.entry.id}
              now={isToday ? now : null}
              onStart={(entry) => {
                if (!log) {
                  toast("아직 불러오는 중이에요");
                  return false;
                }
                return !editing || editing.entry.id === entry?.id || leave();
              }}
              onNew={openNew}
              onOpen={(entry) => editing?.entry.id !== entry.id && open(entry, false)}
              onChange={(entry, range) => {
                cancel();
                putEntry(day, { ...entry, ...range });
                toast(`${spanOf(range)}로 바꿨어요`, { label: "되돌리기", onClick: () => putEntry(day, entry) });
              }}
            />
          </div>
          <div
            data-log-sheet
            className={clsx(
              "min-h-0 flex-col overflow-y-auto px-5 pb-4 min-[56.25rem]:flex",
              editing
                ? "max-[56.2rem]:absolute max-[56.2rem]:inset-x-0 max-[56.2rem]:bottom-0 max-[56.2rem]:z-10 max-[56.2rem]:rounded-t-3xl max-[56.2rem]:border-t max-[56.2rem]:border-line-strong max-[56.2rem]:bg-surface max-[56.2rem]:pt-4 max-[56.2rem]:pb-[max(20px,env(safe-area-inset-bottom))]"
                : "max-[56.2rem]:hidden",
            )}
          >
            <div className="flex min-h-11 items-center justify-between gap-2 max-[56.2rem]:hidden">
              <h3 className="text-[15px] font-medium text-muted">{editing ? (editing.isNew ? "새로 적기" : "업무 고치기") : entries.length ? `적은 업무 ${entries.length}` : "적은 업무"}</h3>
              {!editing && log && (
                <Button size="sm" variant="ghost" onClick={addByTime}>
                  시간 직접 입력
                </Button>
              )}
            </div>
            {editing ? (
              <EntryForm
                entry={editing.entry}
                isNew={editing.isNew}
                error={error}
                onChange={(part) => {
                  setError(null);
                  setEditing({ ...editing, entry: { ...editing.entry, ...part } });
                }}
                onSave={store}
                onCancel={cancel}
                onDelete={() => {
                  const old = entries.find((e) => e.id === editing.entry.id);
                  cancel();
                  removeEntry(day, editing.entry.id);
                  toast("업무를 지웠어요", { label: "되돌리기", onClick: () => old && putEntry(day, old) });
                }}
              />
            ) : entries.length ? (
              <ul className="shrink-0 overflow-hidden rounded-btn border border-line [&>li+li]:border-t [&>li+li]:border-line">
                {byTime(entries).map((e) => (
                  <li key={e.id}>
                    <button type="button" onClick={() => open(e, false)} className="flex min-h-13 w-full items-center gap-2.5 px-3.5 py-2 text-left text-[15px] leading-snug -outline-offset-2 hover:bg-sunken">
                      <time className={clsx(smallClass, "w-11 shrink-0 tabular")}>{clockOf(e.start)}</time>
                      <span className="min-w-0 flex-1">{titleOf(e)}</span>
                      <Pill tone={stateTone[e.state]}>{logStateLabel[e.state]}</Pill>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={smallClass}>왼쪽 시간표를 아래로 끌면 여기에 적을 수 있어요. 한 칸은 10분이고, Enter로 저장, Shift+Enter로 줄을 바꿔요.</p>
            )}
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
          <p className={clsx(smallClass, "mb-3")}>줄 앞의 손잡이를 잡고 끌어 주세요. 이 순서가 ‘당일 업무(우선순위별로)’가 돼요.</p>
          <OrderList entries={entries} onOrder={(next) => orderEntries(day, next)} />
        </div>
      )}

      {step === 3 &&
        (sheet && !asking ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-11 flex-wrap items-center gap-2 px-5">
              <span role="status" className={smallClass}>
                {sheet.note}
              </span>
              <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void divide(true)}>
                다시 쓰기
              </Button>
            </div>
            <PaperPreview
              day={day}
              papers={sheet.papers}
              writer={log?.writer ?? ""}
              needWriter={needWriter && !log?.writer.trim()}
              onChange={(part) => keep({ ...sheet, papers: { ...sheet.papers, ...part } })}
              onWriter={(writer) => {
                setMessage("");
                typeWriter(writer);
              }}
              onWriterDone={saveWriter}
            />
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 place-content-center justify-items-center gap-3.5 p-6 text-center">
            <span aria-hidden className="size-8.5 animate-spin rounded-full border-3 border-sunken border-t-accent motion-reduce:animate-none" />
            <p role="status" className="font-serif text-[20px] font-medium">
              양식에 맞춰 나누는 중이에요
            </p>
            {wait && <p className={smallClass}>{wait}</p>}
            <Button
              size="sm"
              onClick={() => {
                stopAsking();
                byRule("기본 규칙으로 나눴어요");
              }}
            >
              기다리지 않고 기본 규칙으로 나누기
            </Button>
          </div>
        ))}

      {step === 4 && sent && sheet && (
        <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 pb-4">
          <SentView send={sent} text={sheet.papers.team.trim()} fileName={fileNameOf(day)} />
          <div className="flex flex-wrap gap-2.5">
            <Button size="sm" onClick={() => void copy()}>
              과 업무일지 복사
            </Button>
            <Button size="sm" disabled={!!busy} onClick={() => void download()}>
              hwpx 파일 내려받기
            </Button>
          </div>
        </div>
      )}

      <footer className="flex flex-wrap items-center justify-end gap-2.5 border-t border-line px-5 pt-3 pb-[max(16px,env(safe-area-inset-bottom))]">
        <span role="status" className={clsx("mr-auto min-w-0 text-[14px]", message ? "max-md:w-full" : "text-muted max-md:hidden")}>
          {message || (step === 1 && entries.length ? `${entries.length}건, ${lengthOf(total)}` : step === 3 && log?.sentAt ? `${fmt(log.sentAt, "M월 d일 HH:mm")}에 이미 보냈어요` : "")}
        </span>
        {step === 1 ? (
          <Button onClick={(e) => leave() && e.currentTarget.closest("dialog")?.close()}>닫기</Button>
        ) : (
          <Button disabled={busy === "send"} onClick={back}>
            이전
          </Button>
        )}
        {step < 4 && (
          <Button variant="primary" disabled={!!busy || (step === 1 ? !entries.length && !editing : step === 3 && (!sheet || !!asking || !sheet.papers.team.trim()))} onClick={forward}>
            {step < 3 ? "다음" : busy === "send" ? "보내는 중…" : "나에게 카톡 보내기"}
          </Button>
        )}
        {step === 4 && undone && (
          <Button variant="primary" disabled={!!busy} onClick={() => void send()}>
            {busy === "send" ? "보내는 중…" : "못 보낸 것만 다시 보내기"}
          </Button>
        )}
        {step === 4 && !undone && (
          <Button variant="primary" onClick={(e) => e.currentTarget.closest("dialog")?.close()}>
            닫기
          </Button>
        )}
      </footer>
    </Modal>
  );
}
