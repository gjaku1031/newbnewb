"use client";

import clsx from "clsx";
import { TriangleAlert, type LucideIcon } from "lucide-react";
import { createContext, Fragment, useContext, useState, type ReactNode } from "react";
import { Dropdown as CommonDropdown } from "@/components/Dropdown";
import { Sheet } from "@/components/Sheet";
import { buttonClass, Seg as CommonSeg } from "@/components/ui";
import type { Cite, Cites, Figure } from "./types";

/** 공부 화면의 조각들 */

export const Icon = ({ as: As, size = 24 }: { as: LucideIcon; size?: number }) => <As size={size} strokeWidth={1.6} aria-hidden />;

export function Head({ title, over, big, back }: { title: ReactNode; over?: ReactNode; big?: boolean; back?: ReactNode }) {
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
      </div>
      {over && heading}
    </header>
  );
}

/* newb의 공용 부품. 공부 화면은 손가락으로 더 자주 누르므로 크기만 키운다 (44px 이상) */
export const Seg = <T extends string | number>(props: Omit<React.ComponentProps<typeof CommonSeg<T>>, "className">) => (
  <CommonSeg {...props} className="w-full [&>button]:min-h-11 [&>button]:text-[16px]" />
);
export const Dropdown = <T,>(props: Omit<React.ComponentProps<typeof CommonDropdown<T>>, "className">) => <CommonDropdown {...props} className="w-full min-h-13! rounded-btn! text-[17px]!" />;
/** 큰 버튼. 링크에도 쓴다 */
export const primary = clsx("btn", buttonClass({ variant: "primary" }), "w-full min-h-14! text-[18px]");
export const secondary = clsx("btn", buttonClass(), "w-full min-h-14!");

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
    <button type="button" className={secondary} onClick={onRetry}>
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

/** 문제나 노트의 표와 그림. 그림은 img로 그려 안에 든 스크립트가 돌지 않는다 */
export const FigureView = ({ figure: f }: { figure: Figure }) =>
  f.kind === "svg" ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="fig" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(/\sxmlns=/.test(f.svg) ? f.svg : f.svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"'))}`} alt={f.alt} />
  ) : (
    <figure>
      {f.title && (
        <figcaption>
          <small>{f.title}</small>
        </figcaption>
      )}
      <Table head={f.head} rows={f.rows} />
    </figure>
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

const CiteSheet = ({ cite, onClose }: { cite: Cite; onClose: () => void }) => (
  <Sheet title={cite.title} closeButton onClose={onClose}>
    <small>{source(cite)}</small>
    <blockquote className="mt-2 text-[18px]">
      <Quote cite={cite} />
    </blockquote>
  </Sheet>
);
