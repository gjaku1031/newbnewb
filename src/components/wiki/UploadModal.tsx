"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { CircleAlert, CircleCheck, Loader2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui";
import { addSource } from "@/lib/api";
import { checkFile, ExtractError, MAX_TEXT_CHARS, type Extracted, type TextFileType } from "@/lib/extract";
import { sourceTypeLabel } from "@/lib/labels";
import type { SourceType } from "@/lib/types";
import { newClientId, refresh } from "@/components/workspace/store";
import { extractFile } from "./extractFile";

const FORMATS = ["DOCX", "XLSX", "PPTX", "HWP", "HWPX", "TXT", "MD"];
const ACCEPT = FORMATS.map((f) => `.${f.toLowerCase()}`).join(",");
const TYPES: SourceType[] = ["manual", "guideline", "boss_answer", "peer_advice", "note"];

export function UploadButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        <Upload className="size-4" strokeWidth={2} />
        문서 추가
      </Button>
      {open && <UploadModal onClose={() => setOpen(false)} />}
    </>
  );
}

/** 고른 파일 하나. 서버에 같은 id로 보내므로 다시 시도해도 두 번 남지 않는다 */
interface Row {
  id: string;
  name: string;
  state:
    | { step: "reading" }
    | { step: "ready" | "saving"; doc: Extracted; fileType: TextFileType; error?: string }
    | { step: "saved" }
    | { step: "refused"; reason: string };
}

const count = (n: number) => n.toLocaleString("en");

function UploadModal({ onClose }: { onClose: () => void }) {
  const [dragging, setDragging] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [type, setType] = useState<SourceType>("guideline");
  const [saving, setSaving] = useState(false);
  /** 창을 닫으면 읽던 것을 멈춘다 */
  const abort = useRef<AbortController>(null);
  /** 파일을 하나씩 차례로 읽는다 (큰 파일 여러 개가 메모리를 한꺼번에 쓰지 않게) */
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const controller = new AbortController();
    abort.current = controller;
    return () => controller.abort();
  }, []);

  const setState = (id: string, state: Row["state"]) => setRows((list) => list.map((r) => (r.id === id ? { ...r, state } : r)));

  const add = (files: File[]) => {
    const signal = abort.current!.signal;
    for (const file of files) {
      const id = newClientId("s");
      try {
        const fileType = checkFile(file);
        setRows((list) => [...list, { id, name: file.name, state: { step: "reading" } }]);
        queue.current = queue.current.then(async () => {
          if (signal.aborted) return;
          try {
            setState(id, { step: "ready", fileType, doc: await extractFile(file, fileType, signal) });
          } catch (error) {
            setState(id, { step: "refused", reason: reasonOf(error) });
          }
        });
      } catch (error) {
        setRows((list) => [...list, { id, name: file.name, state: { step: "refused", reason: reasonOf(error) } }]);
      }
    }
  };

  const ready = rows.flatMap((r) => (r.state.step === "ready" ? [{ ...r, ...r.state }] : []));
  const reading = rows.some((r) => r.state.step === "reading");
  const savedCount = rows.filter((r) => r.state.step === "saved").length;
  const refused = rows.filter((r) => r.state.step === "refused");
  const done = savedCount > 0 && ready.length === 0 && !reading && !saving;

  const save = async () => {
    setSaving(true);
    for (const { id, name, doc, fileType } of ready) {
      setState(id, { step: "saving", doc, fileType });
      try {
        const title = name.replace(/\.[^.]+$/, "").trim().slice(0, 255) || name;
        await addSource({ id, title, type, fileType, total: doc.total }, doc.text);
        setState(id, { step: "saved" });
      } catch (error) {
        console.error("[sources] 저장 실패", error);
        setState(id, { step: "ready", doc, fileType, error: "저장하지 못했어요. 다시 눌러 주세요" });
      }
    }
    await refresh();
    setSaving(false);
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div role="dialog" aria-label="위키에 문서 추가" className="relative max-h-full w-full max-w-[560px] overflow-y-auto rounded-2xl border border-line bg-surface shadow-pop">
        <div className="flex items-start justify-between gap-4 px-6 pt-5">
          <h2 className="text-[17px] font-semibold">위키에 문서 추가</h2>
          <button
            aria-label="닫기"
            onClick={onClose}
            className="grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-sunken"
          >
            <X className="size-4" />
          </button>
        </div>

        {done ? (
          <div className="px-6 py-6">
            <div className="flex items-start gap-3 rounded-xl bg-ok-soft p-4">
              <CircleCheck className="mt-0.5 size-5 shrink-0 text-ok" />
              <div className="text-[13.5px] leading-relaxed">
                <div className="font-semibold">문서 {savedCount}개의 글자를 저장했어요</div>
                <div className="text-muted">아직 위키로 정리하지는 않았어요.</div>
              </div>
            </div>
            {refused.length > 0 && (
              <div className="mt-4">
                <div className="text-[13px] font-medium">저장하지 않은 파일</div>
                <FileRows rows={refused} />
              </div>
            )}
            <div className="mt-5 flex justify-end">
              <Button onClick={onClose}>닫기</Button>
            </div>
          </div>
        ) : (
          <div className="px-6 pt-5 pb-6">
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                add(Array.from(e.dataTransfer.files));
              }}
              className={clsx(
                "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-9 text-center transition-colors",
                dragging ? "border-accent bg-accent-soft" : "border-line-strong hover:bg-sunken",
              )}
            >
              <Upload className="size-6 text-muted" />
              <div className="mt-2 text-[14px] font-medium">파일을 끌어다 놓거나 클릭해서 선택</div>
              <div className="mt-2 flex flex-wrap justify-center gap-1">
                {FORMATS.map((f) => (
                  <span key={f} className="rounded-[5px] bg-sunken px-1.5 py-0.5 text-[11.5px] text-muted">
                    {f}
                  </span>
                ))}
              </div>
              <div className="mt-2 text-[12px] text-muted">글자만 저장하고 원본 파일은 보관하지 않아요. PDF와 이미지는 아직 올릴 수 없어요.</div>
              <input
                type="file"
                multiple
                accept={ACCEPT}
                className="hidden"
                onChange={(e) => {
                  add(Array.from(e.target.files ?? []));
                  // 같은 파일을 다시 고를 수 있게
                  e.target.value = "";
                }}
              />
            </label>

            {rows.length > 0 && <FileRows rows={rows} onRemove={saving ? undefined : (id) => setRows((list) => list.filter((r) => r.id !== id))} />}

            <div className="mt-5">
              <div className="mb-2 text-[13px] font-medium">어떤 자료인가요?</div>
              <div className="flex flex-wrap gap-1.5">
                {TYPES.map((t) => (
                  <button
                    key={t}
                    onClick={() => setType(t)}
                    className={clsx(
                      "h-8 rounded-full border px-3 text-[13px] transition-colors",
                      type === t
                        ? "border-accent bg-accent-soft font-medium text-accent-ink"
                        : "border-line text-muted hover:bg-sunken",
                    )}
                  >
                    {sourceTypeLabel[t]}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>
                취소
              </Button>
              <Button variant="primary" onClick={save} disabled={saving || reading || ready.length === 0}>
                <Upload className="size-4" />
                {saving ? "저장하는 중…" : reading ? "읽는 중…" : ready.length > 1 ? `${ready.length}개 저장` : "저장"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const reasonOf = (error: unknown) => (error instanceof ExtractError ? error.message : "파일을 읽지 못했어요");

function FileRows({ rows, onRemove }: { rows: Row[]; onRemove?: (id: string) => void }) {
  return (
    <ul className="mt-3 max-h-[240px] space-y-1 overflow-y-auto text-[13px]">
      {rows.map(({ id, name, state }) => (
        <li key={id} className="flex items-center gap-2 rounded-md bg-sunken px-3 py-1.5">
          <span className="min-w-0 flex-1">
            <span className="block truncate">{name}</span>
            <RowStatus state={state} />
          </span>
          {onRemove && state.step !== "saved" && (
            <button type="button" aria-label={`${name} 빼기`} onClick={() => onRemove(id)} className="grid size-6 shrink-0 place-items-center rounded text-muted hover:bg-surface hover:text-ink">
              <X className="size-3.5" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function RowStatus({ state }: { state: Row["state"] }) {
  const line = "flex items-center gap-1 text-[12px]";
  if (state.step === "reading" || state.step === "saving")
    return (
      <span className={clsx(line, "text-muted")}>
        <Loader2 className="size-3 animate-spin" /> {state.step === "reading" ? "글자를 읽는 중" : "저장하는 중"}
      </span>
    );
  if (state.step === "saved")
    return (
      <span className={clsx(line, "text-ok")}>
        <CircleCheck className="size-3" /> 저장함
      </span>
    );
  if (state.step === "refused" || state.error)
    return (
      <span className={clsx(line, "text-danger")}>
        <CircleAlert className="size-3 shrink-0" /> {state.step === "refused" ? state.reason : state.error}
      </span>
    );
  const { total } = state.doc;
  return total > MAX_TEXT_CHARS ? (
    <span className={clsx(line, "text-warn")}>
      <CircleAlert className="size-3 shrink-0" /> 글자가 많아 앞 {count(MAX_TEXT_CHARS)}자만 저장돼요 (전체 {count(total)}자). 모두 남기려면 나눠서 올려 주세요
    </span>
  ) : (
    <span className={clsx(line, "text-muted")}>글자 {count(total)}자</span>
  );
}
