import clsx from "clsx";
import { ChevronLeft, ChevronRight, CircleCheck, CircleDashed, CircleDot, CircleEllipsis, Star, type LucideIcon } from "lucide-react";
import type { Item, ItemStatus, Points, Priority } from "@/lib/types";
import { dday, pointsMeaning, priorityLabel, statusLabel } from "@/lib/items";

/** 페이지 공통 헤더. 넓은 화면은 제목 오른쪽에 일 / 공부 전환 자리를 비워 둔다 (AppShell) */
export function PageHeader({ title, actions, eyebrow }: { title: React.ReactNode; actions?: React.ReactNode; eyebrow?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2.5 px-5 pt-3.5 pb-6 md:px-8 md:pt-9 lg:px-12 lg:pt-10">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-[15px] text-muted">{eyebrow}</div>}
        <h1 className="text-[28px] md:text-[34px]">{title}</h1>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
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
/** 작은 보조 글 */
export const smallClass = "text-[14px] font-normal text-muted";

type Variant = "primary" | "secondary" | "ghost" | "danger";

/** primary: 화면에서 가장 중요한 일 하나. secondary: 그 밖의 버튼. ghost: 취소·더 보기처럼 조용한 것. danger: 되돌릴 수 없는 마지막 한 번 */
export function Button({
  children,
  variant = "secondary",
  size = "md",
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: "sm" | "md";
}) {
  return (
    <button type="button" {...rest} className={clsx(buttonClass({ variant, size }), className)}>
      {children}
    </button>
  );
}

/** 버튼 모양. 링크를 버튼처럼 보일 때 쓴다 */
export const buttonClass = ({ variant = "secondary", size = "md" }: { variant?: Variant; size?: "sm" | "md" } = {}) =>
  clsx(
    "inline-flex items-center justify-center gap-2 text-center font-medium whitespace-nowrap [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:stroke-[1.6]",
    size === "sm" ? "min-h-11 rounded-xl px-3.5 py-1.5 text-[15px] md:min-h-10.5" : "min-h-12 rounded-btn px-4.5 py-2",
    variant === "primary" && "bg-btn text-on-btn disabled:bg-sunken disabled:text-muted",
    variant === "danger" && "bg-[#c5341f] text-white enabled:hover:bg-[#a92a18] disabled:opacity-60",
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

/** 긴 목록을 쪽으로 나눠 넘기는 단추. 한 쪽뿐이면 없다. at은 0부터 */
export function Pager({ label, at, pages, onChange }: { label: string; at: number; pages: number; onChange: (at: number) => void }) {
  if (pages < 2) return null;
  return (
    <nav aria-label={label} className="flex items-center justify-center gap-2">
      <IconButton label="이전 쪽" disabled={at === 0} onClick={() => onChange(at - 1)}>
        <ChevronLeft />
      </IconButton>
      <span aria-live="polite" className="min-w-16 text-center text-[15px] tabular">
        {at + 1} / {pages}
      </span>
      <IconButton label="다음 쪽" disabled={at === pages - 1} onClick={() => onChange(at + 1)}>
        <ChevronRight />
      </IconButton>
    </nav>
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

const priorityStyle: Record<Priority, string> = {
  high: "bg-(--high) text-(--high-ink)",
  mid: "bg-(--mid) text-(--mid-ink)",
  low: "bg-(--low) text-(--low-ink)",
};

/** 중요도 상·중·하. 색과 글자를 늘 함께 쓴다 */
export function PriorityBadge({ p }: { p: Priority }) {
  return (
    <span title={`중요도 ${priorityLabel[p]}`} className={clsx("inline-grid h-6 min-w-8 shrink-0 place-items-center rounded-[7px] px-1.5 text-[13px] leading-none font-semibold", priorityStyle[p])}>
      {priorityLabel[p]}
    </span>
  );
}

/** 끝날까지 남은 날 */
export function DDay({ item }: { item: Item }) {
  const [text, tone] = dday(item);
  return <span className={clsx("font-semibold whitespace-nowrap tabular", { plain: "", near: "text-accent-ink", late: "text-danger", ok: "text-ok", unknown: "text-muted" }[tone])}>{text}</span>;
}

/** 스토리 포인트. 없으면 점선 */
export function PointsBadge({ points }: { points?: Points }) {
  return (
    <span
      title={points ? `스토리 포인트 ${points} · ${pointsMeaning[points]}` : "스토리 포인트 없음"}
      className={clsx("grid h-6.5 min-w-6.5 shrink-0 place-items-center rounded-full px-[7px] text-[14px] tabular", points ? "bg-sunken font-semibold" : "border border-dashed border-line-strong text-muted")}
    >
      {points ?? "–"}
    </span>
  );
}

/** 즐겨찾기 별. 카드 전체가 눌리는 곳에서도 따로 눌린다 */
export function StarButton({ on, onToggle, large = false, className }: { on: boolean; onToggle: () => void; large?: boolean; className?: string }) {
  return (
    <button
      type="button"
      aria-label="즐겨찾기"
      aria-pressed={on}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className={clsx(
        "relative z-[1] grid shrink-0 place-items-center rounded-[10px] hover:bg-sunken",
        large ? "size-11 [&_svg]:size-6.5" : "size-8 after:absolute after:-inset-1.5 [&_svg]:size-5",
        on ? "text-accent" : "text-muted",
        className,
      )}
    >
      <Star aria-hidden strokeWidth={1.6} fill={on ? "currentColor" : "none"} />
    </button>
  );
}

const statusStyle: Record<ItemStatus, [LucideIcon, string]> = {
  todo: [CircleDashed, "text-muted"],
  doing: [CircleDot, "text-accent"],
  review: [CircleEllipsis, "text-warn"],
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

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-card border border-dashed border-line-strong px-6 py-10 text-center">
      <div className="font-medium">{title}</div>
      {children && <div className="mt-1 text-[15px] text-muted">{children}</div>}
    </div>
  );
}
