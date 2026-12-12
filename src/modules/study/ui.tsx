"use client";

import { Check, ChevronDown, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { createContext, Fragment, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Cite, Cites } from "./types";

/** 공부 화면의 조각들 */

export const Icon = ({ as: As, size = 24 }: { as: LucideIcon; size?: number }) => <As size={size} strokeWidth={1.6} aria-hidden />;

/** 오른쪽 위 '일 / 공부' 토글이 들어올 자리 */
export const Corner = createContext<ReactNode>(null);

export function Head({ title, over, big, back }: { title: ReactNode; over?: ReactNode; big?: boolean; back?: ReactNode }) {
  const corner = useContext(Corner);
  const heading = (
    <h1 tabIndex={-1} className={big ? "big" : undefined}>
      {title}
    </h1>
  );
  return (
    <header className="head">
      <div className="row sp">
        {back}
        <div className="g">{over ? <p className="tag">{over}</p> : heading}</div>
        <div className="corner">{corner}</div>
      </div>
      {over && heading}
    </header>
  );
}

export function Seg<T extends string | number>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (value: T) => void }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** 고르는 목록. 폰에서는 아래에서 올라오는 시트, iPad에서는 단추 아래로 펼쳐진다 (study.css) */
export function Dropdown({ label, options, value, onChange }: { label: string; options: readonly (readonly [number, string])[]; value: number; onChange: (value: number) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const chosen = list.current!.querySelector<HTMLElement>("[aria-selected=true]") ?? list.current!.querySelector<HTMLElement>("[role=option]");
    chosen?.focus({ preventScroll: true });
    if (chosen) list.current!.scrollTop = chosen.offsetTop - list.current!.clientHeight / 2;
  }, [open]);
  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      return close();
    }
    const all = [...list.current!.querySelectorAll<HTMLElement>("[role=option]")];
    const now = all.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: now + 1, ArrowUp: now - 1, Home: 0, End: all.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    all[Math.max(0, Math.min(all.length - 1, next))].focus();
  };
  const current = options.find(([v]) => v === value) ?? options[0];
  return (
    <div className="dd">
      <button
        ref={button}
        type="button"
        className="ddb"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${current[1]}`}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          setOpen(true);
        }}
      >
        <span>{current[1]}</span>
        <Icon as={ChevronDown} size={20} />
      </button>
      {open && (
        <>
          <div className="scrim" onClick={close} />
          <div ref={list} className="ddl" role="listbox" aria-labelledby={id} onKeyDown={onKeyDown}>
            <p id={id}>{label} 고르기</p>
            {options.map(([v, text]) => (
              <button
                key={v}
                type="button"
                className="ddo"
                role="option"
                tabIndex={-1}
                aria-selected={v === value}
                onClick={() => {
                  onChange(v);
                  close();
                }}
              >
                <span>{text}</span>
                {v === value && <Icon as={Check} size={20} />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export const Bar = ({ value, max, mark, label }: { value: number; max: number; mark?: number; label?: string }) => (
  <div className="bar" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <i style={{ width: `${max ? (value / max) * 100 : 0}%` }} />
    {mark !== undefined && <b style={{ left: `${mark}%` }} />}
  </div>
);

export const Warn = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="warn">
    <strong>
      <Icon as={TriangleAlert} size={20} />
      {title}
    </strong>
    {children}
  </div>
);

export const Failed = ({ message, onRetry }: { message: string; onRetry: () => void }) => (
  <div className="card">
    <p role="alert">{message}</p>
    <button type="button" className="btn sub" onClick={onRetry}>
      다시 불러오기
    </button>
  </div>
);

/* ───────── 강조·각주가 든 글과 책 발췌 ───────── */

interface Footnotes {
  cites: Cites;
  /** 각주 번호는 화면에 나온 순서. 각주 글마다 [[id]] */
  order: string[];
  open: (id: string) => void;
}
const FootnotesContext = createContext<Footnotes | null>(null);

/** 글에 나오는 각주를 순서대로 모은다 */
export const citesIn = (texts: string[]) => [...new Set(texts.flatMap((t) => [...t.matchAll(/\[\[(\w+)\]\]/g)].map((m) => m[1])))];

/** 안쪽 글의 각주를 누르면 발췌가 뜬다. order: 각주 번호를 매기는 순서 */
export function WithCites({ cites, order, children }: { cites: Cites; order: string[]; children: ReactNode }) {
  const [opened, setOpened] = useState<string | null>(null);
  const cite = opened && cites[opened];
  return (
    <FootnotesContext value={{ cites, order, open: setOpened }}>
      {children}
      {cite && <CiteSheet cite={cite} onClose={() => setOpened(null)} />}
    </FootnotesContext>
  );
}

/** ==강조==와 [[각주]]를 그린다 */
export function Rich({ text }: { text: string }) {
  const notes = useContext(FootnotesContext);
  return text.split(/(==.+?==|\[\[\w+\]\])/).map((part, i) => {
    if (part.startsWith("==") && part.length > 4)
      return (
        <b key={i} className="hl">
          {part.slice(2, -2)}
        </b>
      );
    const id = /^\[\[(\w+)\]\]$/.exec(part)?.[1];
    if (!id) return <Fragment key={i}>{part}</Fragment>;
    const n = notes ? notes.order.indexOf(id) + 1 : 0;
    if (!n) return null;
    return (
      <button key={i} type="button" className="fn" aria-label={`각주 ${n}, ${notes!.cites[id].title} 발췌 보기`} onClick={() => notes!.open(id)}>
        [{n}]
      </button>
    );
  });
}

export const Table = ({ head, rows }: { head: string[]; rows: string[][] }) => (
  <div className="tw">
    <table>
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={i} scope="col">
              <Rich text={h} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r}>
            {row.map((cell, i) =>
              i ? (
                <td key={i}>
                  <Rich text={cell} />
                </td>
              ) : (
                <th key={i} scope="row">
                  <Rich text={cell} />
                </th>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export const source = (c: Cite) => `${c.book} ${c.page}쪽`;
export const Quote = ({ cite }: { cite: Cite }) =>
  cite.head ? (
    <Table head={cite.head} rows={cite.rows ?? []} />
  ) : (
    cite.lines?.map((line, i) => (
      <p key={i}>
        <Rich text={line} />
      </p>
    ))
  );

/** 해설이나 노트 끝의 발췌 모음 */
export function CiteList({ cites, order }: { cites: Cites; order: string[] }) {
  if (!order.length) return null;
  return (
    <section className="grp cite">
      <h2>책에서 발췌</h2>
      <ol>
        {order.map((id, i) => (
          <li key={id}>
            <small>
              [{i + 1}] {source(cites[id])}, {cites[id].title}
            </small>
            <blockquote>
              <Quote cite={cites[id]} />
            </blockquote>
          </li>
        ))}
      </ol>
    </section>
  );
}

function CiteSheet({ cite, onClose }: { cite: Cite; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal();
  }, []);
  return (
    <dialog ref={dialog} className="sh" aria-label="책 발췌" onClose={onClose} onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
      <div className="inner">
        <div className="row sp">
          <div>
            <small>{source(cite)}</small>
            <h2>{cite.title}</h2>
          </div>
          <button type="button" className="ic" aria-label="닫기" onClick={() => dialog.current!.close()}>
            <Icon as={X} />
          </button>
        </div>
        <blockquote>
          <Quote cite={cite} />
        </blockquote>
      </div>
    </dialog>
  );
}
