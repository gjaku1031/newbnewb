import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** 가짜 claude를 쓰게 하는 환경 변수와, 답을 바꾸는 손잡이 */
export function fakeClaude() {
  const dir = mkdtempSync(join(tmpdir(), "newb-fake-claude-"));
  const calls = () => {
    try {
      return readFileSync(join(dir, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { args: string[]; stdin: string; cwd: string; env: string[] });
    } catch {
      return [];
    }
  };
  return {
    env: { CLAUDE_BIN: resolve("test-cf/fake/claude.mjs"), CLAUDE_CONFIG_DIR: dir },
    mode: (m: "ok" | "login" | "expired" | "limit" | "refuse" | "overloaded" | "garbage" | "badflag" | "leak" | "hang") => writeFileSync(join(dir, "mode"), m),
    answer: (v: unknown) => writeFileSync(join(dir, "answer.json"), JSON.stringify(v)),
    calls,
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}

/** 메모 하나에서 모든 종류가 나오는 답 (Claude가 주는 모양) */
export const MEMO_ANSWER = {
  cleaned: "내일 10시 회의실 A에서 회의가 있습니다. 법인카드 영수증은 당일에 올립니다.",
  events: [{ title: "주간 회의", date: "2026-12-13", time: "10:00", location: "회의실 A", from: "팀장님" }],
  tasks: [
    { title: "보고서 초안 쓰기", due: "2026-12-14", from: "팀장님", waitingFor: null },
    { title: "양식 받기", due: "2026-02-31", from: null, waitingFor: "선임님께 최신 양식 위치" },
  ],
  asks: ["결재선이 누구인지"],
  wiki: [
    { slug: "corporate-card", line: "영수증은 쓴 날에 올린다" },
    { slug: "corporate-card", line: "주말에는 쓰지 않는다" },
    { slug: "없는-문서", line: "버려질 줄" },
  ],
  cautions: [{ point: "보고서는 결론부터 쓴다", by: "팀장님", wikiSlug: "weekly-report" }],
};
