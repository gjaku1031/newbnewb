import type { Tag } from "@/lib/items";
import { dtIn } from "@/server/db/convert";
import type { Db } from "@/worker/db/client";
import * as s from "@/worker/db/schema";
import { writeItem } from "@/worker/services/items";
import { eveningBriefing, morningBriefing } from "../test/fixtures/mocks/briefing";
import { cautions } from "../test/fixtures/mocks/cautions";
import { items } from "../test/fixtures/mocks/items";
import { memos } from "../test/fixtures/mocks/memos";
import { questions } from "../test/fixtures/mocks/questions";
import { rescheduleProposal } from "../test/fixtures/mocks/reschedule";
import { sources, wikiPages } from "../test/fixtures/mocks/wiki";
import { seedRevisions } from "../test/fixtures/mocks/wikiRevisions";

const TAGS: Tag[] = [
  { id: "meeting", label: "회의", color: "#12a594" },
  { id: "focus", label: "집중", color: "#e5641b" },
  { id: "report", label: "보고", color: "#c27c0e" },
  { id: "finance", label: "재무", color: "#d6409f" },
  { id: "onboarding", label: "온보딩", color: "#2a7fd4" },
  { id: "personal", label: "개인", color: "#85847e" },
];

/** 시험용 목데이터를 로컬 D1에 넣는다. times>1이면 같은 데이터를 이름만 바꿔 여러 벌 (데이터가 많을 때의 CPU를 재려고) */
export async function seedDemo(db: Db, times = 1) {
  const x = (id: string, n: number) => (n ? `${id}-x${n}` : id);
  await db.batch([db.insert(s.tags).values(TAGS[0]), ...TAGS.slice(1).map((t, i) => db.insert(s.tags).values({ ...t, sort: i + 1 }))]);
  for (let n = 0; n < times; n++) {
    const one = <T>(list: T[], fn: (t: T) => Parameters<Db["batch"]>[0][number]) => list.map(fn);
    const stmts = [
      ...one(sources, (r) => db.insert(s.sources).values({ id: x(r.id, n), title: r.title, type: r.type, fileType: r.fileType, addedOn: r.addedAt, author: "비공개 이름" })),
      ...one(wikiPages, (p) =>
        db.insert(s.wikiPages).values({
          slug: x(p.slug, n), title: p.title, category: p.category, summary: p.summary, body: p.body, createdOn: p.createdAt, updatedOn: p.updatedAt,
          nextReview: p.review.nextReview, intervalDays: p.review.intervalDays, reviewCount: p.review.reviewCount, issues: p.issues ?? null, internalNotes: ["비공개 메모"],
        }),
      ),
      ...wikiPages.flatMap((p) => p.sourceIds.map((id, sort) => db.insert(s.wikiPageSources).values({ slug: x(p.slug, n), sourceId: x(id, n), sort }))),
      ...wikiPages.flatMap((p) => p.links.map((to, sort) => db.insert(s.wikiLinks).values({ fromSlug: x(p.slug, n), toSlug: x(to, n), sort }))),
      ...one(seedRevisions(), (r) =>
        db.insert(s.wikiRevisions).values({
          id: x(r.id, n), slug: x(r.slug, n), version: r.version, at: dtIn(r.at)!, author: r.author, status: r.status, message: r.message, before: r.before, after: r.after, conflicts: r.conflicts,
        }),
      ),
      ...items.flatMap((i) => [...writeItem(db, { ...i, id: x(i.id, n), wikiRefs: i.wikiRefs.map((w) => x(w, n)) })]),
      ...one(memos, (m) => db.insert(s.memos).values({ id: x(m.id, n), text: m.text, at: dtIn(m.createdAt)!, status: m.status, result: m.result ?? null })),
      ...one(questions, (q) =>
        db.insert(s.questions).values({
          ...q, id: x(q.id, n), askedAt: dtIn(q.askedAt)!, answer: q.answer ?? null, feedback: q.feedback ?? null, itemId: items.some((i) => i.id === q.itemId) ? x(q.itemId!, n) : null,
        }),
      ),
      ...one(cautions, (c) =>
        db.insert(s.cautions).values({
          id: x(c.id, n), point: c.point, wrong: c.wrong ?? null, byRole: c.by ?? null, sourceKind: c.source.kind, sourceId: c.source.id ?? null,
          createdOn: c.createdAt, nextReview: c.review.nextReview, intervalDays: c.review.intervalDays, archived: c.archived ?? false,
        }),
      ),
    ];
    const [first, ...rest] = stmts;
    await db.batch([first, ...rest]);
  }
  const p = rescheduleProposal;
  await db.batch([
    db.insert(s.rescheduleProposals).values({ id: p.id, at: dtIn(p.createdAt)!, summary: p.summary, items: p.items }),
    db.insert(s.briefings).values({ kind: "morning", date: morningBriefing.date, generatedAt: dtIn(morningBriefing.generatedAt)!, payload: morningBriefing }),
    db.insert(s.briefings).values({ kind: "evening", date: eveningBriefing.date, generatedAt: dtIn(eveningBriefing.generatedAt)!, payload: eveningBriefing }),
  ]);
}

/** 시험마다 처음 상태로 (가리키는 쪽부터 지운다) */
export async function clear(db: Db) {
  await db.batch([
    db.delete(s.wikiComments), db.delete(s.wikiRevisions), db.delete(s.questions), db.delete(s.cautions), db.delete(s.memos), db.delete(s.items),
    db.delete(s.wikiPages), db.delete(s.sources), db.delete(s.tags), db.delete(s.rescheduleProposals), db.delete(s.briefings), db.delete(s.userSettings),
  ]);
}
