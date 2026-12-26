"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { CircleAlert, CircleCheck, Loader2, Upload, X } from "lucide-react";
import { Dropdown } from "@/components/Dropdown";
import { Sheet } from "@/components/Sheet";
import { Button, IconButton, listClass, Note, smallClass } from "@/components/ui";
import { addSource } from "@/lib/api";
import { checkFile, ExtractError, MAX_TEXT_CHARS, type Extracted, type TextFileType } from "@/lib/extract";
import { sourceTypeLabel } from "@/lib/labels";
import type { SourceType } from "@/lib/types";
import { newClientId, refresh } from "@/components/workspace/store";
import { extractFile } from "./extractFile";

const FORMATS = ["DOCX", "XLSX", "PPTX", "HWP", "HWPX", "TXT", "MD"];
const ACCEPT = FORMATS.map((f) => `.${f.toLowerCase()}`).join(",");
const TYPES = (["manual", "guideline", "boss_answer", "peer_advice", "note"] as const).map((t) => [t, sourceTypeLabel[t]] as const);

export function UploadButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="primary" onClick={() => setOpen(true)}>
        <Upload />
        문서 추가
      </Button>
      {open && <UploadSheet onClose={() => setOpen(false)} />}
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

function UploadSheet({ onClose }: { onClose: () => void }) {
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

  if (done)
    return (
      <Sheet title="위키에 문서 추가" closeButton onClose={onClose}>
        <div className="flex flex-col gap-4">
          <Note tone="ok" icon={CircleCheck} title={`문서 ${savedCount}개를 저장했어요`}>
            <p>Claude가 읽고 위키로 정리하고 있어요.</p>
          </Note>
          {refused.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-[15px] font-medium text-muted">저장하지 않은 파일</p>
              <FileRows rows={refused} />
            </div>
          )}
          <Button variant="primary" onClick={onClose} className="md:self-end">
            닫기
          </Button>
        </div>
      </Sheet>
    );

  return (
    <Sheet title="위키에 문서 추가" onClose={onClose}>
      <div className="flex flex-col gap-3.5">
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
            "flex cursor-pointer flex-col items-center gap-2 rounded-card border border-dashed p-6 text-center has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent-ink",
            dragging ? "border-accent bg-accent-soft" : "border-line-strong hover:bg-sunken",
          )}
        >
          <Upload aria-hidden className="size-5 text-muted" strokeWidth={1.6} />
          파일을 끌어다 놓거나 눌러서 선택
          <span className={smallClass}>{FORMATS.join(", ")}</span>
          <input
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            onChange={(e) => {
              add(Array.from(e.target.files ?? []));
              // 같은 파일을 다시 고를 수 있게
              e.target.value = "";
            }}
          />
        </label>
        <p className={smallClass}>글자만 저장하고 원본 파일은 보관하지 않아요. PDF와 이미지는 아직 올릴 수 없어요.</p>

        {rows.length > 0 && <FileRows rows={rows} onRemove={saving ? undefined : (id) => setRows((list) => list.filter((r) => r.id !== id))} />}

        <div className="flex items-center justify-between gap-3">
          어떤 자료인가요?
          <Dropdown label="자료 종류" options={TYPES} value={type} onChange={setType} />
        </div>

        <div className="flex justify-end gap-2.5">
          <Button variant="ghost" onClick={onClose}>
            취소
          </Button>
          <Button variant="primary" onClick={save} disabled={saving || reading || ready.length === 0}>
            {saving ? "저장하는 중…" : reading ? "읽는 중…" : ready.length > 1 ? `${ready.length}개 저장` : "저장"}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

const reasonOf = (error: unknown) => (error instanceof ExtractError ? error.message : "파일을 읽지 못했어요");

function FileRows({ rows, onRemove }: { rows: Row[]; onRemove?: (id: string) => void }) {
  return (
    <ul className={clsx(listClass, "shrink-0")}>
      {rows.map(({ id, name, state }) => (
        <li key={id} className="flex min-h-14 items-center gap-2 py-1.5 pr-1.5 pl-4">
          <span className="min-w-0 flex-1 leading-snug">
            {name}
            <RowStatus state={state} />
          </span>
          {onRemove && state.step !== "saved" && (
            <IconButton label={`${name} 빼기`} onClick={() => onRemove(id)}>
              <X />
            </IconButton>
          )}
        </li>
      ))}
    </ul>
  );
}

function RowStatus({ state }: { state: Row["state"] }) {
  const line = "flex items-start gap-1.5 text-[14px] [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:stroke-[1.6]";
  if (state.step === "reading" || state.step === "saving")
    return (
      <span className={clsx(line, "text-muted")}>
        <Loader2 aria-hidden className="motion-safe:animate-spin" /> {state.step === "reading" ? "글자를 읽는 중" : "저장하는 중"}
      </span>
    );
  if (state.step === "saved")
    return (
      <span className={clsx(line, "text-ok")}>
        <CircleCheck aria-hidden /> 저장함
      </span>
    );
  if (state.step === "refused" || state.error)
    return (
      <span className={clsx(line, "text-danger")}>
        <CircleAlert aria-hidden /> {state.step === "refused" ? state.reason : state.error}
      </span>
    );
  const { total } = state.doc;
  return total > MAX_TEXT_CHARS ? (
    <span className={clsx(line, "text-warn")}>
      <CircleAlert aria-hidden /> 글자가 많아 앞 {count(MAX_TEXT_CHARS)}자만 저장돼요 (전체 {count(total)}자). 모두 남기려면 나눠서 올려 주세요
    </span>
  ) : (
    <span className={clsx(line, "text-muted")}>글자 {count(total)}자</span>
  );
}
