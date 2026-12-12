import { afterAll, beforeAll, expect, it } from "vitest";
import { describeError } from "@/worker/logError";
import type { Db } from "@/worker/db/client";
import { addComment } from "@/worker/services/wiki";
import { testDb } from "./d1";

let db: Db;
let close: () => Promise<void>;
beforeAll(async () => ({ db, close } = await testDb()));
afterAll(() => close());

const SECRET = "팀장님이 하신 말";
const failure = async (run: () => unknown) => {
  try {
    await run();
  } catch (e) {
    return e;
  }
  throw new Error("실패해야 해요");
};

it("저장이 DB 오류로 실패해도 쓴 글은 기록에 남지 않고, 까닭은 남는다", async () => {
  const error = await failure(() => addComment(db, { id: "c1", slug: "no-page", anchor: null, text: SECRET }));
  // 고치기 전에 새던 값이 실제로 들어 있는 오류여야 뜻이 있다
  expect(String(error)).toContain(SECRET);
  const line = describeError(error);
  expect(line).not.toContain(SECRET);
  expect(line).not.toContain("params");
  expect(line).toContain("FOREIGN KEY constraint failed");
  expect(line).toMatch(/\n\s+at /);
});

it("JSON 오류처럼 원문 조각이 들어간 글도 남기지 않는다", async () => {
  const error = await failure(() => JSON.parse(`${SECRET} {`));
  expect(describeError(error)).toContain("SyntaxError");
  expect(describeError(error)).not.toContain("팀장님");
  expect(describeError(SECRET)).not.toContain(SECRET);
});
