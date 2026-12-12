"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import type { WikiReview } from "@/lib/types";
import { fmt } from "@/lib/date";
import { Button } from "@/components/ui";
import { markReviewed, undoReviewed } from "@/components/wiki/store";

/** 복습했음 버튼: 누르면 다음 복습일이 뒤로 밀린다 (다시 누르면 되돌리기) */
export function ReviewDoneButton({ slug }: { slug: string }) {
  const [done, setDone] = useState<{ prev: WikiReview; next: WikiReview } | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    if (busy) return;
    if (done) {
      undoReviewed(slug, done.prev);
      setDone(null);
      return;
    }
    setBusy(true);
    setDone(await markReviewed(slug));
    setBusy(false);
  };

  return (
    <Button size="sm" onClick={toggle} disabled={busy} title={done ? "되돌리기" : undefined} className="shrink-0">
      <Check />
      {done ? `다음 ${fmt(done.next.nextReview, "M/d")}` : "복습했음"}
    </Button>
  );
}
