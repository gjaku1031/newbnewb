"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ChevronDown, ChevronRight, House, List, Search, ShieldAlert } from "lucide-react";
import { Sheet } from "@/components/Sheet";
import { Button, fieldClass, Pill } from "@/components/ui";
import { isDue, useCautions } from "@/lib/cautionStore";
import { navData } from "./structure";
import { pendingRevisions, useWiki } from "./store";

export function WikiSearch({ value, onChange, className }: { value: string; onChange: (value: string) => void; className?: string }) {
  return (
    <label className={`relative block ${className ?? ""}`}>
      <Search aria-hidden className="absolute top-3.5 left-3.5 size-5 text-muted" strokeWidth={1.6} />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder="위키 검색" aria-label="위키 검색" className={`${fieldClass} pl-11`} />
    </label>
  );
}

const row = "flex min-h-10 w-full items-center gap-2 rounded-[10px] px-2.5 py-1.5 text-left text-[15px] -outline-offset-2 hover:bg-sunken aria-[current]:bg-accent-soft aria-[current]:font-semibold";

/** 위키 목차: 검색 + 접는 장 + 페이지 */
function NavTree({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const current = pathname.startsWith("/wiki/") ? decodeURIComponent(pathname.slice(6)) : null;
  const wiki = useWiki();
  const dueCautions = useCautions().filter(isDue).length;
  const pending = new Set(pendingRevisions(wiki).map((r) => r.slug));
  const [query, setQuery] = useState("");
  const [closed, setClosed] = useState<Set<string>>(new Set());

  const q = query.trim().toLowerCase();
  const chapters = navData(wiki.pages)
    .map((c) => ({ ...c, pages: q ? c.pages.filter((p) => p.title.toLowerCase().includes(q)) : c.pages }))
    .filter((c) => c.pages.length > 0);

  const toggle = (category: string) =>
    setClosed((s) => {
      const next = new Set(s);
      if (!next.delete(category)) next.add(category);
      return next;
    });

  return (
    <nav aria-label="위키 목차">
      <WikiSearch value={query} onChange={setQuery} className="mb-2.5" />
      <Link href="/wiki" onClick={onNavigate} aria-current={pathname === "/wiki" ? "page" : undefined} className={row}>
        <House aria-hidden className="size-5 shrink-0" strokeWidth={1.6} />
        위키 홈
      </Link>
      <Link href="/wiki/cautions" onClick={onNavigate} aria-current={pathname === "/wiki/cautions" ? "page" : undefined} className={`${row} mb-2.5`}>
        <ShieldAlert aria-hidden className="size-5 shrink-0" strokeWidth={1.6} />
        <span className="flex-1">주의할 점</span>
        {dueCautions > 0 && <Pill tone="accent">{dueCautions}</Pill>}
      </Link>

      {chapters.length === 0 && q && <p className="p-2.5 text-[15px] text-muted">찾는 페이지가 없어요</p>}
      {chapters.map((c) => {
        const open = !!q || c.pages.some((p) => p.slug === current) || !closed.has(c.category);
        const Chevron = open ? ChevronDown : ChevronRight;
        return (
          <div key={c.category}>
            <button type="button" onClick={() => toggle(c.category)} aria-expanded={open} className={`${row} font-semibold`}>
              <span className="text-muted tabular">{c.no}</span>
              <span className="flex-1">{c.category}</span>
              <Chevron aria-hidden className="size-4 shrink-0 text-muted" strokeWidth={1.6} />
            </button>
            {open && (
              <ul className="mb-2 ml-2 border-l border-line pl-2">
                {c.pages.map((p) => (
                  <li key={p.slug}>
                    <Link href={`/wiki/${p.slug}`} onClick={onNavigate} aria-current={p.slug === current ? "page" : undefined} className={`${row} leading-snug`}>
                      <span className="min-w-0 flex-1">{p.title}</span>
                      {pending.has(p.slug) ? <Pill tone="accent">확인</Pill> : p.hasIssue && <Pill tone="warn">점검</Pill>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}

/** 넓은 화면: 늘 보이는 목차 칸 */
export function WikiSidebar() {
  return (
    <div className="sticky top-0 h-dvh w-[264px] shrink-0 overflow-y-auto border-r border-line px-3.5 py-8 max-xl:hidden">
      <NavTree />
    </div>
  );
}

/** 목차 칸이 없는 폭: 버튼으로 여는 목차 */
export function WikiTocButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)} className="xl:hidden">
        <List /> 목차
      </Button>
      {open && (
        <Sheet title="위키 목차" closeButton onClose={() => setOpen(false)}>
          <NavTree onNavigate={() => setOpen(false)} />
        </Sheet>
      )}
    </>
  );
}
