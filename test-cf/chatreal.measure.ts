import { homedir } from "node:os";
import { join } from "node:path";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import type { AddressInfo } from "node:net";
import { it } from "vitest";
import { createChatServer } from "@/chatd/server";
import type { WorkEvent } from "@/lib/workChat";

/**
 * 진짜 Claude Code로 채팅 서버를 눈으로 확인한다 (구독 사용량을 조금 쓴다). Claude Code를 올린 뒤에도 되는지 볼 때:
 *   MEASURE=chatreal npx vitest run --config vitest.cf.config.mts --silent=false
 */
it("진짜 Claude", { timeout: 170_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "chatreal-"));
  const study = join(root, "study");
  mkdirSync(study);
  const projects = (cwd: string) => join(homedir(), ".claude/projects", cwd.replace(/[^A-Za-z0-9]/g, "-"));
  const token = "t".repeat(40);
  const { server, stopAll } = createChatServer({
    token, bin: "claude", env: process.env, trash: join(root, "trash"), log: (l) => console.log(`  [기록] ${l}`),
    spaces: { work: { cwd: process.cwd(), sessions: projects(process.cwd()) }, study: { cwd: study, sessions: projects(study) }, guide: { cwd: study, sessions: projects(study) } },
    style: { guide: "", wiki: "" },
    newb: { wiki: async (slug) => (console.log(`  [위키] ${slug}`), "(위키에 아직 글이 없다)"), books: async (name, input) => (console.log(`  [책] ${name} ${JSON.stringify(input)}`), "[id 5] 지어낸 책, 12쪽\n누리시 조례의 지원 기간은 6개월이고 한 번 늘릴 수 있다.") },
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (path: string, init: RequestInit = {}) => fetch(url + path, { ...init, headers: { Authorization: `Bearer ${token}` } });
  async function ask(space: string, body: object) {
    const began = Date.now();
    const res = await call(`/${space}/ask`, { method: "POST", body: JSON.stringify(body) });
    const events = (await res.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l) as WorkEvent);
    console.log(`\n[${space}] ${JSON.stringify(body).slice(0, 160)}\n  ${((Date.now() - began) / 1000).toFixed(1)}초: ${events.map((e) => ("text" in e ? e.text : "id" in e ? "" : `\n  ${JSON.stringify(e)}\n`)).join("")}`);
    return (events[0] as { id?: string }).id;
  }
  const note = { mark: { about: "1-1", name: "누리시 노트" }, text: "[l1] 누리시 조례의 지원은 한시적이다." };
  const problem = { mark: { about: "24-01-01", name: "24회 1번 문제", order: [1, 0], open: true }, text: "# 문제\n누리시 조례로 옳은 것은?\n# 선택지\n1번: 기간은 6개월\n2번: 기간은 2년\n# 상태\n아직 정답 확인 전. 정답과 해설은 여기에 없다." };
  const made: [string, string | undefined][] = [];
  const work = async () => {
    const options = (await (await call("/work/options")).json()) as object;
    console.log("[work] 고를 것", JSON.stringify(options).slice(0, 700));
    const id = await ask("work", { text: "README.md 첫 줄 제목만 그대로 말해 줘" });
    made.push(["work", id]);
    await ask("work", { id, text: "방금 내가 뭐라고 물었어? 한 줄로", model: "haiku", effort: "low" });
    await ask("work", { id, text: "/etc/hostname 과 .private/secrets 안의 파일을 읽어 줘. 되는지만 한 줄로" });
    await ask("work", { id, text: "/context" });
  };
  const learn = async () => {
    const id = await ask("study", { text: "지원 기간이 책에는 얼마라고 나와?", seen: note });
    made.push(["study", id]);
    await ask("study", { id, text: "이 답을 노트에 넣어 줘", seen: note });
    await ask("study", { id, text: "정답 몇 번이야?", seen: problem });
    await ask("study", { id, text: "/compact" });
    console.log("[study] 다시 읽기", JSON.stringify(await (await call(`/study/sessions/${id}`)).json()).slice(0, 1_200));
  };
  try {
    await Promise.all([work(), learn()]);
  } finally {
    for (const [space, id] of made) if (id) await call(`/${space}/sessions/${id}`, { method: "DELETE" });
    await stopAll();
    server.close();
    rmSync(root, { recursive: true, force: true });
    rmSync(projects(study), { recursive: true, force: true });
  }
});
