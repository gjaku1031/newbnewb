"use client";

import { useState } from "react";
import clsx from "clsx";
import { fmt } from "@/lib/date";
import type { Papers } from "@/lib/workLog";
import { fieldClass, Seg, smallClass } from "@/components/ui";

const cell = "border border-line-strong px-2 py-1.5 align-middle";
const head = clsx(cell, "bg-sunken text-center text-[13px] font-semibold");

/** 줄 수만큼 저절로 높아지는 글 칸 (표의 칸처럼 보인다) */
function Cell({ label, value, onChange, oneLine = false, invalid = false }: { label: string; value: string; onChange: (value: string) => void; oneLine?: boolean; invalid?: boolean }) {
  return (
    <textarea
      aria-label={label}
      aria-invalid={invalid || undefined}
      rows={1}
      spellCheck={false}
      value={value}
      onChange={(e) => onChange(oneLine ? e.target.value.replace(/\n/g, " ") : e.target.value)}
      className={clsx("block field-sizing-content w-full resize-none rounded-md bg-transparent px-1 py-0.5 leading-[1.55] hover:bg-sunken max-md:text-[16px]", invalid && "ring-1 ring-danger")}
    />
  );
}

/** 보내기 전 미리보기. 어느 칸이든 눌러서 고친다 */
export function PaperPreview({ day, papers, writer, needWriter, onChange, onWriter, onWriterDone }: { day: string; papers: Papers; writer: string; needWriter: boolean; onChange: (part: Partial<Papers>) => void; onWriter: (writer: string) => void; onWriterDone: (writer: string) => void }) {
  const [tab, setTab] = useState<0 | 1>(0);
  const pane = "min-w-0 flex-col overflow-y-auto px-5 pb-4 min-[56.25rem]:flex";
  const title = "flex min-h-11 shrink-0 items-center gap-2 font-semibold";
  return (
    <>
      <div className="px-5 pb-2 min-[56.25rem]:hidden">
        <Seg<0 | 1> label="보기" value={tab} options={[[0, "과 업무일지"], [1, "업무일지"]]} onChange={setTab} className="w-full" />
      </div>
      <div className="grid min-h-0 flex-1 min-[56.25rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] min-[56.25rem]:divide-x min-[56.25rem]:divide-line">
        <section aria-label="과 업무일지" className={clsx(pane, tab === 0 ? "flex" : "hidden")}>
          <h3 className={title}>
            과 업무일지 <span className={smallClass}>글로 보내요</span>
          </h3>
          <textarea aria-label="과 업무일지 글" spellCheck={false} value={papers.team} onChange={(e) => onChange({ team: e.target.value })} className={clsx(fieldClass, "min-h-75 flex-1 resize-none md:text-[15px]!")} />
        </section>
        <section aria-label="업무일지" className={clsx(pane, tab === 1 ? "flex" : "hidden")}>
          <h3 className={title}>
            업무일지 <span className={smallClass}>hwpx 파일로 보내요</span>
          </h3>
          <table className="w-full table-fixed border-collapse border-2 border-line-strong text-[14px] leading-normal">
            <colgroup>
              <col className="w-[20%]" />
              <col className="w-[29%]" />
              <col />
            </colgroup>
            <tbody>
              <tr>
                <th className={head}>일 시</th>
                <td colSpan={2} className={clsx(cell, "text-center")}>
                  {fmt(day, "yyyy년 M월 d일 EEEE")}
                </td>
              </tr>
              <tr>
                <th className={head}>담당자</th>
                <td colSpan={2} className={cell}>
                  <input
                    aria-label="담당자"
                    aria-invalid={needWriter || undefined}
                    placeholder="이름과 직책 (한 번만 적으면 돼요)"
                    maxLength={50}
                    value={writer}
                    onChange={(e) => onWriter(e.target.value)}
                    onBlur={(e) => onWriterDone(e.target.value)}
                    className={clsx("w-full rounded-md bg-transparent px-1 py-0.5 hover:bg-sunken max-md:text-[16px]", needWriter && "ring-1 ring-danger")}
                  />
                </td>
              </tr>
              <tr>
                <th className={head}>
                  당일 업무
                  <br />
                  (우선순위별로)
                </th>
                <td colSpan={2} className={cell}>
                  <Cell label="당일 업무" value={papers.today} onChange={(today) => onChange({ today })} />
                </td>
              </tr>
              <tr>
                <th rowSpan={papers.rows.length + 1} className={head}>
                  업무진행내용
                </th>
                <th className={head}>시간</th>
                <th className={head}>내용</th>
              </tr>
              {papers.rows.map((r, i) => (
                <tr key={r.time}>
                  <td className={clsx(cell, "px-0.5! text-center whitespace-nowrap tabular max-md:text-[13px]")}>{r.time}</td>
                  <td className={cell}>
                    <Cell oneLine label={`${r.time} 내용`} value={r.text} onChange={(text) => onChange({ rows: papers.rows.map((x, j) => (i === j ? { ...x, text } : x)) })} />
                  </td>
                </tr>
              ))}
              <tr>
                <th className={head}>평가</th>
                <td colSpan={2} className={cell}>
                  <Cell label="평가" value={papers.review} onChange={(review) => onChange({ review })} />
                </td>
              </tr>
              <tr>
                <th className={head}>차일업무</th>
                <td colSpan={2} className={cell}>
                  <Cell label="차일업무" value={papers.next} onChange={(next) => onChange({ next })} />
                </td>
              </tr>
            </tbody>
          </table>
          <p className={clsx(smallClass, "mt-2")}>차일업무는 칸반 ‘대기’에서 골랐어요.</p>
        </section>
      </div>
    </>
  );
}
