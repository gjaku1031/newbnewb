import clsx from "clsx";
import { Calendar, Circle, CircleCheck, CircleDashed, CircleDot, Hourglass, ListChecks, type LucideIcon } from "lucide-react";
import type { DisplayKind, ItemStatus, Priority, Verdict } from "@/lib/types";
import { KIND_META, statusLabel } from "@/lib/items";

/** 페이지 공통 헤더. 넓은 화면은 제목 오른쪽에 일 / 공부 전환 자리를 비워 둔다 (AppShell) */
export function PageHeader({ title, actions, eyebrow }: { title: React.ReactNode; actions?: React.ReactNode; eyebrow?: React.ReactNode }) {
  return (
    <header className="px-5 pt-3.5 pb-6 md:px-8 md:pt-9 lg:px-12 lg:pt-10">
      <div className="min-w-0 md:pr-[150px]">
        {eyebrow && <div className="mb-1 text-[15px] text-muted">{eyebrow}</div>}
        <h1 className="text-[28px] md:text-[34px]">{title}</h1>
      </div>
      {actions && <div className="mt-2.5 flex flex-wrap items-center gap-2.5">{actions}</div>}
    </header>
  );
}

/** 페이지 본문 여백. 폰은 아래 탭과 빠른 메모 버튼만큼 비운다 */
export function PageBody({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={clsx("px-5 pb-[calc(120px+env(safe-area-inset-bottom))] md:px-8 md:pb-25 lg:px-12", className)}>{children}</div>;
}

export function Card({ children, className, as: As = "div" }: { children: React.ReactNode; className?: string; as?: "div" | "section" | "article" }) {
  return <As className={clsx("rounded-card border border-line bg-surface", className)}>{children}</As>;
}

/** 제목이 바깥에 붙는 묶음. 안에는 보통 listClass 목록이나 Card가 온다 */
export function Group({ title, right, id, className, children }: { title: React.ReactNode; right?: React.ReactNode; id?: string; className?: string; children: React.ReactNode }) {
  return (
    <section id={id} className={clsx("flex flex-col gap-2.5", className)}>
      <div className="flex min-h-6 items-center gap-2">
        <h2 className="flex-1 text-[15px] leading-snug font-medium text-muted">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

/** 눈에 띄어야 하는 알림 상자. title은 색 있는 굵은 첫 줄 */
export function Note({
  tone,
  icon: Icon,
  title,
  right,
  children,
  ...rest
}: { tone: "ok" | "warn" | "danger" | "accent"; icon?: LucideIcon; title?: React.ReactNode; right?: React.ReactNode } & Omit<React.HTMLAttributes<HTMLElement>, "title" | "className">) {
  return (
    <section
      {...rest}
      className={clsx(
        "flex flex-col gap-2 rounded-btn px-4.5 py-4",
        { ok: "bg-ok-soft", warn: "bg-warn-soft", danger: "bg-danger-soft", accent: "bg-accent-soft" }[tone],
      )}
    >
      {title && (
        <div className="flex items-center gap-2">
          <strong className={clsx("flex min-w-0 flex-1 items-center gap-2 font-semibold", { ok: "text-ok", warn: "text-warn", danger: "text-danger", accent: "text-accent-ink" }[tone])}>
            {Icon && <Icon aria-hidden className="size-5 shrink-0" strokeWidth={1.6} />}
            {title}
          </strong>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

/** 줄마다 선으로 나뉜 목록의 ul·ol */
export const listClass = "overflow-hidden rounded-card border border-line bg-surface [&>li+li]:border-t [&>li+li]:border-line";
/** 목록의 한 줄 (링크·버튼·글자) */
export const rowClass = "flex min-h-14 w-full items-center gap-3.5 px-4.5 py-3 text-left -outline-offset-2 [a&]:hover:bg-sunken [button&]:hover:bg-sunken";
/** 점으로 나열하는 짧은 글 */
export const dotsClass =
  "flex flex-col gap-2 [&>li]:relative [&>li]:pl-4 [&>li]:before:absolute [&>li]:before:top-[0.65em] [&>li]:before:left-0.5 [&>li]:before:size-[5px] [&>li]:before:rounded-full [&>li]:before:bg-muted";
/** 작은 보조 글 */
export const smallClass = "text-[14px] font-normal text-muted";

export function CardTitle({
  children,
  icon,
  right,
  className,
}: {
  children: React.ReactNode;
  icon?: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx("flex items-center justify-between gap-3 px-5 pt-4 pb-3", className)}>
      <h2 className="flex items-center gap-2 text-[15px] font-medium text-muted">
        {icon}
        {children}
      </h2>
      {right}
    </div>
  );
}

/** primary: 화면에서 가장 중요한 일 하나. secondary: 그 밖의 버튼. ghost: 취소·더 보기처럼 조용한 것 */
export function Button({
  children,
  variant = "secondary",
  size = "md",
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md";
}) {
  return (
    <button type="button" {...rest} className={clsx(buttonClass({ variant, size }), className)}>
      {children}
    </button>
  );
}

/** 버튼 모양. 링크를 버튼처럼 보일 때 쓴다 */
export const buttonClass = ({ variant = "secondary", size = "md" }: { variant?: "primary" | "secondary" | "ghost"; size?: "sm" | "md" } = {}) =>
  clsx(
    "inline-flex items-center justify-center gap-2 text-center font-medium whitespace-nowrap [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:stroke-[1.6]",
    size === "sm" ? "min-h-11 rounded-xl px-3.5 py-1.5 text-[15px] md:min-h-10.5" : "min-h-12 rounded-btn px-4.5 py-2",
    variant === "primary" && "bg-btn text-on-btn disabled:bg-sunken disabled:text-muted",
    variant === "secondary" && "border border-line-strong bg-surface text-ink enabled:hover:bg-sunken disabled:text-muted [a&]:hover:bg-sunken",
    variant === "ghost" && "px-2.5 text-muted enabled:hover:bg-sunken enabled:hover:text-ink [a&]:hover:bg-sunken [a&]:hover:text-ink",
  );

/** 그림만 있는 버튼. label이 이름이 된다 */
export function IconButton({ label, className, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      {...rest}
      className={clsx("grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-sunken hover:text-ink [&_svg]:size-5 [&_svg]:stroke-[1.6]", className)}
    >
      {children}
    </button>
  );
}

/** 글을 쓰는 칸 (input·textarea). 폰에서 16px보다 작으면 iOS가 화면을 확대한다 */
export const fieldClass =
  "block w-full min-h-12 rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 text-[17px] leading-relaxed md:text-[16px]";

/** 둘셋 가운데 하나를 고르는 칸 (보기 전환, 유형 등) */
export function Seg<T extends string | number>({
  label,
  options,
  value,
  onChange,
  disabled,
  className,
}: {
  label: string;
  options: readonly (readonly [value: T, label: React.ReactNode])[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={clsx(segClass, className)}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} disabled={disabled} onClick={() => onChange(v)} className={clsx(segItemClass(v === value), "min-h-10")}>
          {text}
        </button>
      ))}
    </div>
  );
}
export const segClass = "inline-grid grid-flow-col auto-cols-fr gap-1 rounded-btn bg-sunken p-1";
export const segItemClass = (on: boolean) =>
  clsx(
    "flex items-center justify-center gap-1.5 rounded-[10px] px-3.5 text-[15px] whitespace-nowrap [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:stroke-[1.6]",
    on ? "bg-surface font-semibold text-ink ring-1 ring-line" : "text-muted hover:text-ink",
  );

/** 짧은 상태 꼬리표 (확인 대기, 반영됨 …) */
export function Pill({ tone, children }: { tone?: "ok" | "warn" | "danger" | "accent"; children: React.ReactNode }) {
  return (
    <span
      className={clsx(
        "inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-[13px] font-semibold whitespace-nowrap",
        tone === "ok" && "bg-ok-soft text-ok",
        tone === "warn" && "bg-warn-soft text-warn",
        tone === "danger" && "bg-danger-soft text-danger",
        tone === "accent" && "bg-accent-soft text-accent-ink",
        !tone && "bg-sunken text-muted",
      )}
    >
      {children}
    </span>
  );
}

export const priorityLabel: Record<Priority, string> = {
  P0: "지금 당장",
  P1: "오늘·내일",
  P2: "이번 주",
  P3: "다음 주",
  P4: "여유 있음",
  P5: "언젠가",
};

const priorityStyle: Record<Priority, string> = {
  P0: "border-transparent bg-(--p0-bg) text-(--p0-ink)",
  P1: "border-transparent bg-(--p1-bg) text-(--p1-ink)",
  P2: "border-transparent bg-(--p2-bg) text-(--p2-ink)",
  P3: "border-transparent bg-(--p3-bg) text-(--p3-ink)",
  P4: "border-line-strong text-muted",
  P5: "border-dashed border-line-strong text-muted",
};

/** 급할수록 진하게 찬다. compact: 달력 조각 안처럼 좁은 곳 */
export function PriorityBadge({ p, compact = false }: { p: Priority; compact?: boolean }) {
  return (
    <span
      title={priorityLabel[p]}
      className={clsx(
        "inline-grid shrink-0 place-items-center border text-[13px] leading-none font-semibold tabular",
        compact ? "h-[19px] min-w-[27px] rounded-[5px] px-1" : "h-6 min-w-8 rounded-[7px] px-1.5",
        priorityStyle[p],
      )}
    >
      {p}
    </span>
  );
}

export const kindIcon: Record<DisplayKind, LucideIcon> = { event: Calendar, simple: Circle, task: ListChecks };

/** 항목 유형: 일정 / 단순 작업 / 작업 (고정 3종). 색과 그림을 함께 쓴다 */
export function KindTag({ kind }: { kind: DisplayKind }) {
  const { label, color } = KIND_META[kind];
  const Icon = kindIcon[kind];
  return (
    <span style={{ color }} className="inline-flex shrink-0 items-center gap-1.5 text-[14px] whitespace-nowrap">
      <Icon aria-hidden className="size-4" strokeWidth={1.6} />
      {label}
    </span>
  );
}

const statusStyle: Record<ItemStatus, [LucideIcon, string]> = {
  todo: [CircleDashed, "text-muted"],
  doing: [CircleDot, "text-accent"],
  waiting: [Hourglass, "text-warn"],
  done: [CircleCheck, "text-ok"],
};

/** 진행 상태 (할 일만) */
export function StatusBadge({ status }: { status: ItemStatus }) {
  const [Icon, color] = statusStyle[status];
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-[15px] whitespace-nowrap">
      <Icon aria-hidden className={clsx("size-[17px]", color)} strokeWidth={1.6} />
      {statusLabel[status]}
    </span>
  );
}

/** 자유 태그. 색은 사용자가 아무거나 고르므로 점에만 쓴다 */
export function ItemTagChip({ label, color }: { label: string; color: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-[14px] whitespace-nowrap text-muted">
      <span aria-hidden style={{ background: color }} className="size-2 shrink-0 rounded-full" />
      {label}
    </span>
  );
}

const verdictStyle: Record<Verdict, [label: string, tone: "ok" | "warn" | "accent"]> = {
  ANSWER: ["확답", "ok"],
  ANSWER_WITH_CAVEAT: ["조건부 답", "warn"],
  NEED_INFO: ["알아올 것 있음", "accent"],
};

export function VerdictBadge({ v }: { v: Verdict }) {
  const [label, tone] = verdictStyle[v];
  return <Pill tone={tone}>{label}</Pill>;
}

/** 가로 진척률 바 */
export function ProgressBar({
  value,
  className,
  tone = "accent",
}: {
  value: number;
  className?: string;
  tone?: "accent" | "ok";
}) {
  return (
    <div className={clsx("h-1.5 w-full overflow-hidden rounded-full bg-sunken", className)}>
      <div
        className={clsx("h-full rounded-full transition-[width]", tone === "ok" ? "bg-ok" : "bg-accent")}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

/** 원형 진척률 */
export function ProgressRing({ value, size = 44, stroke = 4.5 }: { value: number; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const done = value >= 100;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--sunken)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={done ? "var(--ok)" : "var(--accent)"}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value / 100)}
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-[11px] font-semibold tabular">{value}%</span>
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-card border border-dashed border-line-strong px-6 py-10 text-center">
      <div className="font-medium">{title}</div>
      {children && <div className="mt-1 text-[15px] text-muted">{children}</div>}
    </div>
  );
}
