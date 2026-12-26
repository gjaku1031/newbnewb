import clsx from "clsx";
import { smallClass } from "@/components/ui";

/** 설정 한 묶음: 제목과 설명은 바깥, 안은 줄마다 선으로 나뉜 상자 */
export function SettingsSection({ id, title, description, right, children }: { id: string; title: string; description?: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-8 flex-col gap-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="font-serif text-[20px] leading-snug font-medium">
            {title}
          </h2>
          {description && <p className={clsx(smallClass, "mt-1")}>{description}</p>}
        </div>
        {right}
      </div>
      <div className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">{children}</div>
    </section>
  );
}

/** 이름 + 고치는 것 한 줄 */
export function Row({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-3">
      <div className="min-w-0 flex-1 basis-45">
        {label}
        {hint && <p className={smallClass}>{hint}</p>}
      </div>
      {children}
    </div>
  );
}
