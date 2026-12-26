"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import type { Report, SendState } from "@/lib/kakaoTypes";
import * as actions from "@/lib/api";
import { fmt } from "@/lib/date";
import { keepReport, useReports, useRooms } from "@/lib/kakaoStore";
import { toShown } from "@/lib/listText";
import { ListField } from "@/components/ListField";
import { PairWindow } from "@/components/item/parts";
import { toast } from "@/components/Toast";
import { Button, buttonClass, smallClass } from "@/components/ui";
import { newClientId, refresh } from "@/components/workspace/store";

type Step = 1 | 2 | 3;
const clock = () => Date.now();
const TITLE = { 1: "보고", 2: "어느 방에 보낼까요?", 3: "이대로 보낼까요?" };
const roomsClass = "overflow-hidden rounded-2xl border border-line [&>*+*]:border-t [&>*+*]:border-line";
const roomRow = "flex min-h-13 items-center gap-3 px-4 py-2";

/** 카톡으로 보고: 쓰기 → 받을 방 → 확인하고 보내기. 넓은 화면은 오른쪽에 보낸 이력 */
export function ReportWindow({ onClose }: { onClose: () => void }) {
  const rooms = useRooms().filter((r) => r.registered && !r.missing);
  const [tab, setTab] = useState<0 | 1>(0);
  const [step, setStep] = useState<Step>(1);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  /** 다듬기 전의 글 */
  const [raw, setRaw] = useState<string | null>(null);
  const [message, setMessage] = useState<React.ReactNode>("");
  const [busy, setBusy] = useState<"polish" | "send" | null>(null);
  /** '다음'을 빠르게 두 번 눌러 그대로 보내지는 일을 막는다 */
  const stepAt = useRef(0);
  /** 결과를 받지 못한 보내기. 같은 글을 같은 방에 다시 누르면 같은 번호로 보내 두 번 나가지 않는다 */
  const unsure = useRef<{ key: string; id: string } | null>(null);
  const closed = useRef<AbortController>(null);
  const open = useRef(true);
  useEffect(() => {
    const controller = new AbortController();
    closed.current = controller;
    open.current = true;
    return () => {
      controller.abort();
      open.current = false;
    };
  }, []);

  const targets = rooms.filter((r) => picked.includes(r.id));
  const ready = !busy && (step === 1 ? !!text.trim() : targets.length > 0);
  const go = (next: Step) => {
    stepAt.current = clock();
    setStep(next);
  };

  const polish = async () => {
    setBusy("polish");
    setMessage("위키에서 양식을 찾는 중…");
    try {
      const done = await actions.askClaude("newb.polish", { text: text.trim() }, closed.current!.signal, (n) => setMessage(n ?? "위키에서 양식을 찾는 중…"));
      setRaw(text);
      setText(toShown(done.text));
      setMessage(
        done.page ? (
          <>
            위키 ‘
            <Link href={`/wiki/${done.page.slug}`} className="underline underline-offset-3">
              {done.page.title}
            </Link>
            ’{done.form ? `의 ${done.form}` : ""}로 다듬었어요
          </>
        ) : (
          "맞는 양식이 없어 말투만 다듬었어요"
        ),
      );
    } catch (error) {
      if (!open.current) return;
      setMessage(error instanceof Error ? error.message : "다듬지 못했어요. 다시 눌러 주세요.");
    }
    setBusy(null);
  };

  const send = async () => {
    setBusy("send");
    const body = { text: text.trim(), roomIds: targets.map((r) => r.id) };
    const key = JSON.stringify(body);
    const id = unsure.current?.key === key ? unsure.current.id : newClientId("r");
    unsure.current = { key, id };
    let result: string;
    let clear = true;
    try {
      const r = await actions.sendReport({ id, ...body });
      unsure.current = null;
      if (!r.ok) {
        result = r.error;
        clear = false;
      } else {
        keepReport(r.data);
        result = summary(r.data);
        clear = r.data.rooms.some((x) => x.state !== "failed");
      }
    } catch {
      await refresh();
      result = "결과를 받지 못했어요. 보낸 이력을 확인해 주세요.";
      clear = false;
    }
    if (!open.current) return toast(result, { label: "업무 보기", href: "/tasks" });
    setBusy(null);
    setMessage(result);
    if (clear) {
      setText("");
      setPicked([]);
      setRaw(null);
    }
    go(1);
  };

  const submit = () => {
    if (!ready || clock() - stepAt.current < 500) return;
    if (step === 3) void send();
    else go((step + 1) as Step);
  };

  const left = (
    <>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 className="font-serif text-[22px] font-medium">{TITLE[step]}</h2>
        <span className={clsx(smallClass, "tabular")}>{step} / 3</span>
      </div>
      <div className="flex flex-1 flex-col gap-4">
        {step === 1 && (
          <>
            <div className="flex min-h-11 flex-wrap items-center gap-2.5">
              <Button size="sm" disabled={!!busy || !text.trim()} onClick={polish}>
                위키 양식으로 다듬기
              </Button>
              <span role="status" className={clsx(smallClass, "min-w-0 flex-1")}>
                {message}
              </span>
              {raw !== null && !busy && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setText(raw);
                    setRaw(null);
                    setMessage("");
                  }}
                >
                  원래대로
                </Button>
              )}
            </div>
            <ListField
              label="보낼 말"
              data-autofocus
              value={text}
              readOnly={busy === "polish"}
              onChange={(v) => {
                setText(v);
                if (raw === null) setMessage("");
              }}
              onSubmit={submit}
              rows={9}
              placeholder={"예) 주간 보고서 다 썼어요\n고객 문의는 12건이었음"}
              boxClassName="flex-1"
              className="flex-1"
            />
          </>
        )}
        {step === 2 &&
          (rooms.length ? (
            <div className={roomsClass}>
              {rooms.map((r) => (
                <label key={r.id} className={clsx(roomRow, "cursor-pointer hover:bg-sunken has-checked:bg-accent-soft")}>
                  <input type="checkbox" checked={picked.includes(r.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, r.id] : p.filter((x) => x !== r.id)))} className="size-5 accent-accent" />
                  <span className="min-w-0 flex-1">{r.name}</span>
                  <span className={smallClass}>{r.detail}</span>
                </label>
              ))}
            </div>
          ) : (
            <p>
              등록한 채팅방이 없어요.{" "}
              <Link href="/settings#rooms" className={clsx(buttonClass({ size: "sm" }), "ml-1")}>
                설정에서 등록하기
              </Link>
            </p>
          ))}
        {step === 3 && (
          <>
            <div>
              <p className={clsx(smallClass, "mb-1.5")}>보낼 말</p>
              <p className="rounded-2xl rounded-br-[4px] bg-accent-soft px-4 py-3 leading-relaxed break-words whitespace-pre-wrap">{text.trim()}</p>
            </div>
            <div>
              <p className={clsx(smallClass, "mb-1.5")}>받을 방 {targets.length}</p>
              <ul className={roomsClass}>
                {targets.map((r) => (
                  <li key={r.id} className={roomRow}>
                    <span className="min-w-0 flex-1">{r.name}</span>
                    <span className={smallClass}>{r.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
      <div className="flex justify-end gap-2.5">
        <Button disabled={busy === "send"} onClick={() => (step === 1 ? onClose() : go((step - 1) as Step))}>
          {step === 1 ? "닫기" : "이전"}
        </Button>
        <Button type="submit" variant={step === 3 ? "danger" : "primary"} disabled={!ready}>
          {busy === "send" ? "보내는 중…" : step === 3 ? `${targets.length}곳에 보내기` : "다음"}
        </Button>
      </div>
    </>
  );

  return (
    <PairWindow
      label="보고"
      tabs={["보내기", "보낸 이력"]}
      tab={tab}
      onTab={setTab}
      onClose={onClose}
      onSubmit={submit}
      left={left}
      right={
        <>
          <h2 className="font-serif text-[22px] font-medium">보낸 이력</h2>
          <History
            onAgain={(report) => {
              if (busy) return;
              setText(report.text);
              setPicked([]);
              setRaw(null);
              setMessage("");
              setTab(0);
              go(1);
            }}
          />
        </>
      }
    />
  );
}

const count = (r: Report, ...states: SendState[]) => r.rooms.filter((x) => states.includes(x.state)).length;
function summary(r: Report) {
  const [sent, failed, unsure] = [count(r, "sent"), count(r, "failed"), count(r, "unknown", "sending")];
  if (sent === r.rooms.length) return `${sent}곳에 보냈어요`;
  if (failed === r.rooms.length) return `보내지 못했어요. ${r.rooms[0].error ?? ""}`;
  return [sent && `${sent}곳에 보냈어요.`, failed && `${failed}곳은 못 보냈어요.`, unsure && `${unsure}곳은 나갔는지 모르니 카톡에서 확인해 주세요.`].filter(Boolean).join(" ");
}

const STATE: Record<SendState, [label: string, className: string]> = {
  sent: ["", "border-line-strong"],
  sending: ["보내는 중", "border-line-strong text-muted"],
  failed: ["못 보냄", "border-danger text-danger"],
  unknown: ["확인 필요", "border-warn text-warn"],
};

function History({ onAgain }: { onAgain: (r: Report) => void }) {
  const reports = useReports();
  const [retrying, setRetrying] = useState<string | null>(null);
  const retry = async (id: string) => {
    setRetrying(id);
    try {
      const r = await actions.retryReport(id);
      if (r) keepReport(r);
      toast(r ? summary(r) : "지난 보고를 찾지 못했어요");
    } catch {
      await refresh();
      toast("결과를 받지 못했어요. 이력을 확인해 주세요.");
    }
    setRetrying(null);
  };
  if (!reports.length) return <p className={smallClass}>아직 보낸 것이 없어요</p>;
  return (
    <div className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1">
      {reports.map((r) => (
        <article key={r.id} className="flex flex-col gap-2.5 rounded-2xl border border-line bg-bg px-4 py-3.5">
          <p className="text-[15px] leading-relaxed break-words whitespace-pre-wrap">{r.text}</p>
          <ul className="flex flex-wrap gap-1.5">
            {r.rooms.map((x) => (
              <li key={x.id} title={x.error} className={clsx("rounded-[9px] border px-2.5 py-0.5 text-[14px]", STATE[x.state][1])}>
                {x.name}
                {STATE[x.state][0] && <b className="ml-1.5 font-semibold">{STATE[x.state][0]}</b>}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <span className={clsx(smallClass, "flex-1 tabular")}>{fmt(r.at, "M/d (EEE) HH:mm")}</span>
            {count(r, "failed") > 0 && (
              <Button size="sm" disabled={retrying === r.id} onClick={() => retry(r.id)}>
                못 보낸 {count(r, "failed")}곳에 보내기
              </Button>
            )}
            <Button size="sm" onClick={() => onAgain(r)}>
              다시 보내기
            </Button>
          </div>
        </article>
      ))}
    </div>
  );
}
